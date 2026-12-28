# Stands in for the settings portal of the desktop in tests: light or dark, as the file in argv[1] says
# ("1" dark, "2" light). Changing the file is like switching the system over.
import dbus, dbus.service, sys
from dbus.mainloop.glib import DBusGMainLoop
from gi.repository import GLib

DBusGMainLoop(set_as_default=True)
bus = dbus.SessionBus()
name = dbus.service.BusName('org.freedesktop.portal.Desktop', bus)
S = 'org.freedesktop.portal.Settings'
path = sys.argv[1]
scheme = lambda: int(open(path).read().strip() or 0)

class Portal(dbus.service.Object):
    def __init__(self):
        super().__init__(bus, '/org/freedesktop/portal/desktop')
        self.now = scheme()
        GLib.timeout_add(200, self.look)

    def value(self, space, key):
        if (space, key) != ('org.freedesktop.appearance', 'color-scheme'):
            raise dbus.exceptions.DBusException('no such setting', name='org.freedesktop.portal.Error.NotFound')
        return dbus.UInt32(self.now, variant_level=1)

    @dbus.service.method(S, in_signature='ss', out_signature='v')
    def Read(self, space, key): return dbus.UInt32(self.now, variant_level=2) if self.value(space, key) is not None else None
    @dbus.service.method(S, in_signature='ss', out_signature='v')
    def ReadOne(self, space, key): return self.value(space, key)
    @dbus.service.method(S, in_signature='as', out_signature='a{sa{sv}}')
    def ReadAll(self, spaces): return {'org.freedesktop.appearance': {'color-scheme': dbus.UInt32(self.now)}}
    @dbus.service.signal(S, signature='ssv')
    def SettingChanged(self, space, key, value): pass

    @dbus.service.method('org.freedesktop.DBus.Properties', in_signature='ss', out_signature='v')
    def Get(self, interface, prop): return dbus.UInt32(2, variant_level=1)
    @dbus.service.method('org.freedesktop.host.portal.Registry', in_signature='sa{sv}')
    def Register(self, app, options): pass

    def look(self):
        if scheme() != self.now:
            self.now = scheme()
            print('scheme', self.now, flush=True)
            self.SettingChanged('org.freedesktop.appearance', 'color-scheme', dbus.UInt32(self.now, variant_level=1))
        return True

Portal()
GLib.MainLoop().run()
