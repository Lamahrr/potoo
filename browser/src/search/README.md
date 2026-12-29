# Search filter

`engines.json` says how the page of each search engine is built. When a layout changes, only this file needs a look.

| Field | Meaning |
|---|---|
| `hosts` | Addresses of the engine. `*` stands for a whole ending such as `de` or `co.uk` |
| `path`, `only` | Only this path, and only these values in the address (`""`: missing). Keeps the filter off pictures, videos and news |
| `results` | The box with all hits. Potoo's line goes above it |
| `hit` | One hit |
| `link` | The link in a hit. Used if it leads out of the search engine |
| `shown` | Where the hit shows its address, for engines that hide where the link leads |
| `indent` | How many pixels the text of the hits starts to the right of their box, so that Potoo's line is above it |

If `results` or `hit` finds nothing, or a hit shows no address, the page stays as it is.

The selectors for Google and DuckDuckGo started out from [ublacklist/builtin](https://github.com/ublacklist/builtin):

> MIT License. Copyright (c) 2025 iorate
>
> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
