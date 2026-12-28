import UIKit

/// What is particular to Bastion Afterdark; the rest of the shell is the same for every bundled web game.
enum Game {
    /// The game's folder in the bundle, copied from the Android app's assets.
    static let folder = "game"
    /// Behind the page until it paints, and around it.
    static let background = UIColor(red: 0x0B / 255.0, green: 0x11 / 255.0, blue: 0x0F / 255.0, alpha: 1)
    /// The page fills the screen and keeps clear of the notch itself.
    static let fullBleed = true
    static let pause = "window.__bastionLifecycle && __bastionLifecycle('pause')"
    static let resume = "window.__bastionLifecycle && __bastionLifecycle('resume')"
    /// The methods of HostBridge.kt. There is no exitApp(): iOS apps are left with the home gesture. The game keeps its
    /// records in localStorage, which iOS may clear when the phone runs out of space, so each write is also kept natively.
    static let bridge = """
    window.AndroidHost = {
      haptic: kind => post('haptic', kind),
      keepScreenOn: on => post('awake', on),
      version: () => app.version,
    };
    for (const key in app.records) if (localStorage.getItem(key) === null) localStorage.setItem(key, app.records[key]);
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) { write.call(this, key, value); save(String(key), String(value)); };
    """
}
