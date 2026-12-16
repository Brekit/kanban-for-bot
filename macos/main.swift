import AppKit
import WebKit

@MainActor
final class BoardApp: NSObject, NSApplicationDelegate {
    private let window = NSWindow(
        contentRect: NSRect(x: 0, y: 0, width: 1100, height: 610),
        styleMask: [.titled, .closable, .miniaturizable, .resizable],
        backing: .buffered, defer: false)
    private let board = LocalBoard()
    private var pendingWorkspace: String?

    func application(_ application: NSApplication, open urls: [URL]) {
        guard let url = urls.last, url.scheme == "kanbanfloat", url.host == "board" else { return }
        let workspace = URLComponents(url: url, resolvingAgainstBaseURL: false)?
            .queryItems?.first(where: { $0.name == "workspace" })?.value
        if window.contentView === board.view {
            if let workspace { board.load(workspace: workspace) }
            window.deminiaturize(nil)
            window.makeKeyAndOrderFront(nil)
            application.activate(ignoringOtherApps: true)
        } else {
            pendingWorkspace = workspace
        }
    }

    private let pin = NSButton(checkboxWithTitle: "置頂", target: nil, action: nil)

    func applicationDidFinishLaunching(_ notification: Notification) {
        window.title = "Kanban Float"
        window.isReleasedWhenClosed = false
        window.contentMinSize = NSSize(width: 460, height: 320)
        window.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        let frameName = "DemoBoard"
        let saved = UserDefaults.standard.string(forKey: "NSWindow Frame " + frameName)
        window.setFrameAutosaveName(frameName)
        // AppKit may translate the saved frame onto the currently active display.
        let values = saved?.split(separator: " ").prefix(4).compactMap { Double($0) } ?? []
        if values.count == 4 {
            let frame = NSRect(x: values[0], y: values[1], width: values[2], height: values[3])
            let titleBar = NSRect(x: frame.minX, y: frame.maxY - 24, width: frame.width, height: 24)
            let canDrag = NSScreen.screens.contains { screen in
                let visible = screen.visibleFrame.intersection(titleBar)
                return visible.width >= 100 && visible.height >= 18
            }
            if canDrag {
                window.setFrame(frame, display: false)
            } else if let screen = NSScreen.main {
                let bounds = screen.visibleFrame
                let width = min(frame.width, bounds.width)
                let height = min(frame.height, bounds.height)
                window.setFrame(NSRect(x: bounds.midX - width / 2, y: bounds.midY - height / 2,
                                       width: width, height: height), display: false)
            }
        } else {
            window.center()
        }
        window.appearance = NSAppearance(named: .darkAqua)
        pin.target = self
        pin.action = #selector(updateLevel)
        pin.keyEquivalent = "p"
        pin.keyEquivalentModifierMask = [.command, .shift]
        pin.toolTip = "切換置頂 ⇧⌘P"
        pin.state = .on
        pin.sizeToFit()
        let accessory = NSTitlebarAccessoryViewController()
        accessory.layoutAttribute = .right
        accessory.view = NSView(frame: NSRect(x: 0, y: 0, width: pin.frame.width + 22, height: 28))
        pin.setFrameOrigin(NSPoint(x: 4, y: (28 - pin.frame.height) / 2))
        accessory.view.addSubview(pin)
        window.addTitlebarAccessoryViewController(accessory)
        updateLevel()

        window.contentView = board.view
        board.load(workspace: pendingWorkspace)
        let menu = NSMenu()
        let appMenu = NSMenu()
        menu.addItem(withTitle: "Kanban Float", action: nil, keyEquivalent: "").submenu = appMenu
        appMenu.addItem(withTitle: "關閉視窗", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        appMenu.addItem(withTitle: "結束 Kanban Float", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        NSApp.mainMenu = menu
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    @objc private func updateLevel() {
        window.level = pin.state == .on ? .floating : .normal
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        window.deminiaturize(nil)
        window.makeKeyAndOrderFront(nil)
        return true
    }
}

let app = NSApplication.shared
let delegate = BoardApp()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
