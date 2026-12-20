# Stands in for the notifications of the desktop, so that tests do not bother the user, and prints what arrives.
import dbus, dbus.service, json
from dbus.mainloop.glib import DBusGMainLoop
from gi.repository import GLib
DBusGMainLoop(set_as_default=True); bus=dbus.SessionBus(); name=dbus.service.BusName('org.freedesktop.Notifications',bus)
I='org.freedesktop.Notifications'
class N(dbus.service.Object):
    @dbus.service.method(I,in_signature='susssasa{sv}i',out_signature='u')
    def Notify(self,app,rep,icon,summ,body,acts,hints,t):
        print(json.dumps({'app': app, 'icon': icon, 'title': summ, 'hints': {k: 'image' if k == 'image-data' else str(v) for k, v in hints.items()}}), flush=True); return 1
    @dbus.service.method(I,out_signature='as')
    def GetCapabilities(self): return ['actions','body','body-hyperlinks','body-images','body-markup','icon-static','inline-reply','persistence']
    @dbus.service.method(I,out_signature='ssss')
    def GetServerInformation(self): return ('Plasma','KDE','6','1.2')
    @dbus.service.method(I,in_signature='u')
    def CloseNotification(self,i): pass
N(bus,'/org/freedesktop/Notifications'); GLib.MainLoop().run()
