// libpotoo-codecs.so: decodes H.264 and AAC with the FFmpeg of the Flatpak runtime
// (org.freedesktop.Platform.codecs-extra). Holds no decoder itself. Compiled against the headers of the
// runtime, loaded by libavcodec_potoo.c.
#include <stdlib.h>
#include <string.h>
#include <libavcodec/avcodec.h>
#include <libavutil/pixdesc.h>
#include "potoo_codecs.h"

typedef struct Decoder {
    AVCodecContext *ctx;
    AVPacket *packet;
    AVFrame *frame;
} Decoder;

static const AVCodec *find(int codec)
{
    // By name first: FFmpeg's own, not one that hands over to hardware
    const AVCodec *found = avcodec_find_decoder_by_name(codec == POTOO_H264 ? "h264" : "aac");
    return found ? found : avcodec_find_decoder(codec == POTOO_H264 ? AV_CODEC_ID_H264 : AV_CODEC_ID_AAC);
}

static void decoder_close(void *opaque)
{
    Decoder *d = opaque;
    if (!d)
        return;
    avcodec_free_context(&d->ctx);
    av_packet_free(&d->packet);
    av_frame_free(&d->frame);
    free(d);
}

static void *decoder_open(const PotooConfig *config)
{
    const AVCodec *codec = find(config->codec);
    Decoder *d = calloc(1, sizeof(*d));
    if (!codec || !d)
        goto fail;
    d->ctx = avcodec_alloc_context3(codec);
    d->packet = av_packet_alloc();
    d->frame = av_frame_alloc();
    if (!d->ctx || !d->packet || !d->frame)
        goto fail;
    if (config->extradata_size > 0) {
        d->ctx->extradata = av_mallocz(config->extradata_size + AV_INPUT_BUFFER_PADDING_SIZE);
        if (!d->ctx->extradata)
            goto fail;
        memcpy(d->ctx->extradata, config->extradata, config->extradata_size);
        d->ctx->extradata_size = config->extradata_size;
    }
    if (config->strict)
        d->ctx->err_recognition |= AV_EF_EXPLODE;
    if (config->codec == POTOO_H264) {
        d->ctx->width = config->width;
        d->ctx->height = config->height;
        d->ctx->thread_count = config->threads > 0 ? config->threads : 1;
        d->ctx->thread_type = FF_THREAD_SLICE | (config->low_delay ? 0 : FF_THREAD_FRAME);
    } else {
        d->ctx->sample_rate = config->sample_rate;
        if (config->channels > 0)
            av_channel_layout_default(&d->ctx->ch_layout, config->channels);
    }
    if (avcodec_open2(d->ctx, codec, NULL) < 0)
        goto fail;
    return d;
fail:
    decoder_close(d);
    return NULL;
}

static int decoder_send(void *opaque, const uint8_t *data, int size, int64_t pts, int64_t dts, int key)
{
    Decoder *d = opaque;
    int ret;
    if (!data)
        return avcodec_send_packet(d->ctx, NULL);
    // A copy, so it has the padding at the end that FFmpeg reads into
    if ((ret = av_new_packet(d->packet, size)) < 0)
        return ret;
    memcpy(d->packet->data, data, size);
    d->packet->pts = pts;
    d->packet->dts = dts;
    if (key)
        d->packet->flags |= AV_PKT_FLAG_KEY;
    ret = avcodec_send_packet(d->ctx, d->packet);
    av_packet_unref(d->packet);
    return ret;
}

static int decoder_receive(void *opaque, PotooFrame *out)
{
    Decoder *d = opaque;
    AVFrame *f = d->frame;
    int ret = avcodec_receive_frame(d->ctx, f);   // Releases the one before
    if (ret < 0)
        return ret;
    memset(out, 0, sizeof(*out));
    out->pts = f->pts;
    out->dts = f->pkt_dts;
    out->data = f->extended_data;
    out->linesize = f->linesize;
    out->key = !!(f->flags & AV_FRAME_FLAG_KEY);
    out->profile = d->ctx->profile;
    out->level = d->ctx->level;
    if (d->ctx->codec_type == AVMEDIA_TYPE_VIDEO) {
        out->width = f->width;
        out->height = f->height;
        out->pix_fmt = av_get_pix_fmt_name(f->format);
        out->sar_num = f->sample_aspect_ratio.num;
        out->sar_den = f->sample_aspect_ratio.den;
        out->range = f->color_range;
        out->primaries = f->color_primaries;
        out->trc = f->color_trc;
        out->space = f->colorspace;
        out->chroma_location = f->chroma_location;
        out->pict_type = f->pict_type;
        out->interlaced = !!(f->flags & AV_FRAME_FLAG_INTERLACED);
        out->top_field_first = !!(f->flags & AV_FRAME_FLAG_TOP_FIELD_FIRST);
        out->reorder = d->ctx->has_b_frames;
    } else {
        if (f->format != AV_SAMPLE_FMT_FLTP)
            return AVERROR_PATCHWELCOME;
        out->samples = f->nb_samples;
        out->sample_rate = f->sample_rate;
        out->channels = f->ch_layout.nb_channels;
        out->channel_mask = f->ch_layout.order == AV_CHANNEL_ORDER_NATIVE ? f->ch_layout.u.mask : 0;
    }
    return 0;
}

static void decoder_flush(void *opaque)
{
    avcodec_flush_buffers(((Decoder *)opaque)->ctx);
}

__attribute__((visibility("default"))) const PotooCodecs *potoo_codecs_get(void)
{
    static const PotooCodecs codecs = {
        POTOO_CODECS_ABI, decoder_open, decoder_send, decoder_receive, decoder_flush, decoder_close,
    };
    // Same rule as FFmpeg itself has for programs: the same major version, at least this minor one
    if (avcodec_version() >> 16 != LIBAVCODEC_VERSION_MAJOR || avcodec_version() < LIBAVCODEC_VERSION_INT)
        return NULL;
    if (!find(POTOO_H264) || !find(POTOO_AAC))
        return NULL;
    av_log_set_level(AV_LOG_QUIET);
    return &codecs;
}
