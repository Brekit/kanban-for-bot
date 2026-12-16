import AppKit
import WebKit

private func readLocalBoard(_ arguments: [String]) throws -> String {
    guard let script = Bundle.main.path(forResource: "read", ofType: "cjs") else {
        throw CocoaError(.fileNoSuchFile)
    }
    let process = Process()
    process.executableURL = URL(fileURLWithPath: "/usr/bin/env")
    process.arguments = ["node", script] + arguments
    var environment = ProcessInfo.processInfo.environment
    environment["PATH"] = [environment["PATH"] ?? "", "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"].joined(separator: ":")
    process.environment = environment
    let pipe = Pipe()
    process.standardOutput = pipe
    process.standardError = FileHandle.nullDevice
    try process.run()
    let data = pipe.fileHandleForReading.readDataToEndOfFile()
    process.waitUntilExit()
    guard process.terminationStatus == 0, let result = String(data: data, encoding: .utf8) else {
        throw CocoaError(.fileReadUnknown)
    }
    return result
}

@MainActor
final class LocalBoard: NSObject, WKScriptMessageHandlerWithReply, WKNavigationDelegate {
    private let page = Bundle.main.url(forResource: "board", withExtension: "html")!
    private var workspace: String?
    private var generation = 0
    private var botIDs = Set<String>()
    private let defaults = UserDefaults.standard
    private(set) lazy var view: WKWebView = {
        let config = WKWebViewConfiguration()
        config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "kanban")
        let view = WKWebView(frame: .zero, configuration: config)
        view.navigationDelegate = self
        return view
    }()

    func load(workspace: String? = nil) {
        self.workspace = workspace
        generation += 1
        botIDs.removeAll()
        view.loadFileURL(page, allowingReadAccessTo: page)
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        action.request.url == page ? .allow : .cancel
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping @MainActor @Sendable (Any?, String?) -> Void) {
        guard message.frameInfo.isMainFrame, message.webView?.url == page,
              let body = message.body as? [String: Any], let action = body["action"] as? String else {
            replyHandler(nil, "未知請求")
            return
        }
        let id = body["id"] as? String ?? ""
        guard action == "bots" || action == "reload" || botIDs.contains(id) else {
            replyHandler(nil, "請重新選擇本機 Bot")
            return
        }
        switch action {
        case "select", "reload":
            if action == "select" { defaults.set(id, forKey: "lastBot") }
            replyHandler(nil, nil)
            load()
        case "open":
            var link = URLComponents()
            link.scheme = "orca"
            link.host = "bot"
            link.path = "/" + id
            if let number = body["number"] as? Int {
                link.queryItems = [URLQueryItem(name: "botItem", value: String(number))]
            }
            guard let url = link.url, NSWorkspace.shared.open(url) else {
                replyHandler(nil, "無法開啟 Orca")
                return
            }
            replyHandler("正在開啟 Orca", nil)
        case "bots", "board":
            let args = action == "bots" ? ["bots", workspace ?? ""] : ["board", id, body["range"] as? String ?? ""]
            let requestGeneration = generation
            Task {
                do {
                    let result = try await Task.detached { try readLocalBoard(args) }.value
                    guard requestGeneration == generation else {
                        replyHandler(nil, "看板已切換")
                        return
                    }
                    if action == "bots" {
                        let roster = try JSONDecoder().decode(Roster.self, from: Data(result.utf8))
                        if let issue = roster.issue {
                            replyHandler(nil, issue + " (" + (roster.code ?? "read") + ")")
                            return
                        }
                        botIDs = Set((roster.bots ?? []).map(\.id))
                        replyHandler(["roster": result, "last": defaults.string(forKey: "lastBot") ?? ""], nil)
                    } else {
                        defaults.set(id, forKey: "lastBot")
                        replyHandler(result, nil)
                    }
                } catch {
                    replyHandler(nil, "無法讀取本機看板，請確認 Orca 已啟動。")
                }
            }
        default:
            replyHandler(nil, "未知操作")
        }
    }

    private struct Roster: Decodable {
        struct Bot: Decodable { let id: String }
        let bots: [Bot]?
        let issue: String?
        let code: String?
    }
}
