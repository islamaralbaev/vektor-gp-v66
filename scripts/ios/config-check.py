"""Structural checks only: this does not invoke Xcode or claim a native compile."""
from pathlib import Path
import plistlib, json, re, xml.etree.ElementTree as E
root = Path(__file__).resolve().parents[2]
app = root / 'ios/App/App'
info = plistlib.loads((app / 'Info.plist').read_bytes())
orientation = ['UIInterfaceOrientationLandscapeLeft', 'UIInterfaceOrientationLandscapeRight']
assert info['UISupportedInterfaceOrientations'] == orientation
assert info['UISupportedInterfaceOrientations~ipad'] == orientation
assert info['UIRequiresFullScreen'] and info['UIStatusBarHidden']
assert info['NSLocalNetworkUsageDescription'] and info['NSMotionUsageDescription']
ats = info['NSAppTransportSecurity']
assert ats['NSAllowsLocalNetworking']
assert not ats.get('NSAllowsArbitraryLoads') and not ats.get('NSAllowsArbitraryLoadsInWebContent')
assert set(ats['NSExceptionDomains']) == {'10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '169.254.0.0/16', 'fc00::/7', 'fe80::/10'}
for key, value in ats['NSExceptionDomains'].items():
    assert value == {'NSExceptionAllowsInsecureHTTPLoads': True}
privacy = plistlib.loads((app / 'PrivacyInfo.xcprivacy').read_bytes())
assert privacy['NSPrivacyTracking'] is False
project = (root / 'ios/App/App.xcodeproj/project.pbxproj').read_text()
assert project.count('CURRENT_PROJECT_VERSION = 66;') == 2
assert project.count('MARKETING_VERSION = 3.1.0;') == 2
assert project.count('IPHONEOS_DEPLOYMENT_TARGET = 15.0;') >= 2
assert project.count('PRODUCT_BUNDLE_IDENTIFIER = uz.vektorgp.game;') == 2
assert project.count('A66000010000000000000001') == 2
assert project.count('A66000010000000000000002') == 3
assert 'DEVELOPMENT_TEAM =' not in project, 'Do not hard-code another person’s team'
assert 'gameWindow.rootViewController = GameViewController()' in (app / 'SceneDelegate.swift').read_text()
main = E.parse(app / 'Base.lproj/Main.storyboard')
assert main.find('.//viewController').get('customClass') == 'GameViewController'
E.parse(app / 'Base.lproj/LaunchScreen.storyboard')
scheme = E.parse(root / 'ios/App/App.xcodeproj/xcshareddata/xcschemes/App.xcscheme')
assert scheme.find('.//ArchiveAction').get('buildConfiguration') == 'Release'
assert all(ref.get('BlueprintIdentifier') == '504EC3031FED79650016851F' for ref in scheme.findall('.//BuildableReference'))
# Every declared app icon and splash file exists and is a PNG at the required size.
for asset in ['AppIcon.appiconset', 'Splash.imageset']:
    directory = app / 'Assets.xcassets' / asset
    for image in json.loads((directory / 'Contents.json').read_text())['images']:
        data = (directory / image['filename']).read_bytes()
        assert data[:8] == b'\x89PNG\r\n\x1a\n'
        w = int.from_bytes(data[16:20], 'big'); h = int.from_bytes(data[20:24], 'big')
        if asset.startswith('AppIcon'): assert (w,h) == (1024,1024)
print('PASS: iOS plist, landscape, LAN-only ATS, permission text, scene controller, privacy resource, icons, bundle/build metadata (structural; Xcode not run).')
# Synced assets need to match the current web build, including workers/fonts/models.
dist = root / 'dist'
if dist.exists() and (app / 'public').exists():
    count = 0
    for file in dist.rglob('*'):
        if file.is_file():
            assert file.read_bytes() == (app / 'public' / file.relative_to(dist)).read_bytes(), str(file)
            count += 1
    print(f'PASS: {count} web files match the iOS copy byte for byte.')
