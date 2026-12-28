# Stands in for the password stores of the desktop in tests: KWallet with a made-up key for Brave, the
# Secret Service with one for Chrome. Prints every question, so the tests can see who asked for what.
import dbus, dbus.service, json
from dbus.mainloop.glib import DBusGMainLoop
from gi.repository import GLib

DBusGMainLoop(set_as_default=True)
bus = dbus.SessionBus()
names = [dbus.service.BusName(name, bus) for name in ('org.kde.kwalletd6', 'org.freedesktop.secrets')]
said = lambda *what: print(json.dumps(what), flush=True)

W = 'org.kde.KWallet'
class Wallet(dbus.service.Object):
    @dbus.service.method(W, out_signature='s')
    def networkWallet(self): return 'kdewallet'
    @dbus.service.method(W, in_signature='sxs', out_signature='i')
    def open(self, wallet, window, app): said('kwallet open', wallet, app); return 7
    @dbus.service.method(W, in_signature='isss', out_signature='s')
    def readPassword(self, handle, folder, key, app):
        said('kwallet read', folder, key)
        return 'brave-test-geheim' if (handle, folder, key) == (7, 'Brave Keys', 'Brave Safe Storage') else ''
    @dbus.service.method(W, in_signature='ibs', out_signature='i')
    def close(self, handle, force, app): return 0

S = 'org.freedesktop.Secret.Service'
ROOT = '/org/freedesktop/secrets'
ITEM, SESSION = ROOT + '/collection/login/1', ROOT + '/session/1'
class Secrets(dbus.service.Object):
    @dbus.service.method(S, in_signature='sv', out_signature='vo')
    def OpenSession(self, algorithm, data): said('secrets session', algorithm); return (dbus.String('', variant_level=1), dbus.ObjectPath(SESSION))
    @dbus.service.method(S, in_signature='a{ss}', out_signature='aoao')
    def SearchItems(self, wanted):
        said('secrets search', dict(wanted))
        return (dbus.Array([dbus.ObjectPath(ITEM)] if wanted.get('application') == 'chrome' else [], signature='o'), dbus.Array([], signature='o'))
    @dbus.service.method(S, in_signature='ao', out_signature='aoo')
    def Unlock(self, items): return (dbus.Array([], signature='o'), dbus.ObjectPath('/'))
    @dbus.service.method(S, in_signature='aoo', out_signature='a{o(oayays)}')
    def GetSecrets(self, items, session):
        return dbus.Dictionary({dbus.ObjectPath(i): (dbus.ObjectPath(session), dbus.ByteArray(b''), dbus.ByteArray(b'chrome-test-geheim'), 'text/plain') for i in items if i == ITEM}, signature='o(oayays)')

class Session(dbus.service.Object):
    @dbus.service.method('org.freedesktop.Secret.Session')
    def Close(self): said('secrets close')

Wallet(bus, '/modules/kwalletd6'); Secrets(bus, ROOT); Session(bus, SESSION)
GLib.MainLoop().run()
