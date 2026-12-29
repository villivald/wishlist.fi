"""Check opt-in embedding and development signing before a phone install."""

import os
import plistlib
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def verify_group(path, bundle, group, extension=False):
    team = os.environ["TEAM_ID"]
    signed = plistlib.loads(subprocess.check_output(
        ["codesign", "-d", "--xml", "--entitlements", "-", path]))
    profile = plistlib.loads(subprocess.check_output(
        ["security", "cms", "-D", "-i", path / "embedded.mobileprovision"]))
    require(profile["TeamIdentifier"] == [team] and not profile.get("LocalProvision"), "Wrong team")
    require(os.environ["PHONE_UDID"] in profile["ProvisionedDevices"], "Wrong test phone")
    require(profile["ExpirationDate"].replace(tzinfo=timezone.utc) > datetime.now(timezone.utc), "Expired profile")
    identifier = f"{team}.{bundle}"
    for permissions in (signed, profile["Entitlements"]):
        require(permissions["application-identifier"] == identifier, "Wrong application identifier")
        require(permissions["com.apple.developer.team-identifier"] == team, "Wrong signing team")
        require(permissions.get("get-task-allow") is True, "Expected development signing")
        require(permissions.get("com.apple.security.application-groups") == [group], "Wrong shared container")
    if extension:
        require(set(signed.get("keychain-access-groups", [])) <= {identifier}, "Unexpected shared Keychain")
        require(not signed.get("com.apple.developer.associated-domains"), "Unexpected universal links")
        require(not signed.get("com.apple.developer.applesignin"), "Unexpected sign-in")


app = Path(sys.argv[1])
mode = sys.argv[2]
host = plistlib.loads((app / "Info.plist").read_bytes())
extensions = list(app.glob("PlugIns/*.appex"))
enabled = mode == "simulator-daily" or (
    mode in ("device-daily", "sessions") and os.environ.get("WISHLIST_SHARE_EXTENSION") == "1"
)
if not enabled:
    require(not extensions and "WishlistShareGroup" not in host, "Unexpected Share extension")
    sys.exit(0)

bundle = host["CFBundleIdentifier"]
group = f"group.{bundle}.share"
require(host.get("WishlistShareGroup") == group, "Host group mismatch")
require(len(extensions) == 1, "Expected one embedded Share extension")
extension = extensions[0]
info = plistlib.loads((extension / "Info.plist").read_bytes())
require(info["CFBundleIdentifier"] == bundle + ".share", "Wrong extension identity")
for field in ("WishlistShareGroup", "CFBundleVersion", "CFBundleShortVersionString", "DTPlatformName"):
    require(info[field] == host[field], f"Extension mismatch for {field}")
require(info["NSExtension"]["NSExtensionPointIdentifier"] == "com.apple.share-services", "Wrong extension type")
require(not {"CFBundleURLTypes", "SessionsHost", "NSAppTransportSecurity"}.intersection(info), "Unexpected network configuration")
require(not any(p.suffix.lower() in {".p8", ".cer", ".crt", ".der", ".pem", ".key", ".p12", ".jsbundle"}
                for p in extension.rglob("*")), "Unexpected file in Share extension")
if not mode.startswith("simulator"):
    verify_group(app, bundle, group)
    verify_group(extension, bundle + ".share", group, extension=True)
print("Verified Share extension:", mode)
