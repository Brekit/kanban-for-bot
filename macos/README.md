# macOS floating board prototype

Build on macOS with Swift 6 and Node.js installed.

```sh
bash macos/build.sh
open "macos/Kanban Float.app"
```

The window shows local Orca bots, refreshes the visible board every 30 seconds, and opens items in Orca. The title bar checkbox controls always-on-top. The window joins macOS Spaces and remembers its position and size.

This is an early prototype. Node.js and the Orca CLI must be discoverable in the app's environment. The separate Orca command launcher has not been integrated. Remote bots and full-screen Spaces require further testing.
