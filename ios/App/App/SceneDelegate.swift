import UIKit
import Capacitor

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        // Reuse a storyboard-created game window instead of starting a second WKWebView.
        let gameWindow = window ?? UIWindow(windowScene: windowScene)
        if !(gameWindow.rootViewController is GameViewController) {
            gameWindow.rootViewController = GameViewController()
        }
        window = gameWindow
        gameWindow.makeKeyAndVisible()

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}

/** Full-screen landscape game; the HTML HUD handles safe-area insets. */
class GameViewController: CAPBridgeViewController {
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .landscape }
    override var prefersStatusBarHidden: Bool { true }
    // prefersHomeIndicatorAutoHidden Capacitor 8'da `public` (open emas), uni override qilib bo'lmaydi.
}
