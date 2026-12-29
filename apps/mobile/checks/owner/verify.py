"""Verify the standalone owner application before any private installation."""
import os
import plistlib
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path


def require(condition, message):
    if not condition:
        raise SystemExit(message)


app = Path(sys.argv[1])
mode = sys.argv[2]
entries = {
    "simulator": b"owner-read-simulator",
    "simulator-create": b"owner-create-simulator",
    "simulator-daily": b"owner-daily-simulator",
    "device": b"owner-read-device",
    "device-create": b"owner-create-device",
    "device-daily": b"owner-daily-device",
}
require(mode in entries, "Unexpected owner build type")
simulator = mode.startswith("simulator")
bundle = "fi.wishlist.mobile.owner" + (".rehearsal" if simulator else "")
info = plistlib.loads((app / "Info.plist").read_bytes())
require(info["CFBundleIdentifier"] == bundle, "Wrong application")
require(info["CFBundleDisplayName"] == ("Owner Rehearsal" if simulator else "Wishlist Owner"), "Wrong display name")
require(info["DTPlatformName"] == ("iphonesimulator" if simulator else "iphoneos"), "Incorrect platform")
require(not any(k.startswith("Sessions") for k in info), "Unexpected test settings")
for field in ("CFBundleURLTypes", "NSLocalNetworkUsageDescription", "NSBonjourServices", "NSAppTransportSecurity", "NSUserActivityTypes"):
    require(field not in info, "Unexpected networking or link configuration")
js = (app / "main.jsbundle").read_bytes()
require(b"wishlist.fi" in js and entries[mode] in js, "Missing owner entry point")
require(all(marker not in js for key, marker in entries.items() if key != mode), "Mixed entry points")
require(b"Fixture-only-password!" not in js, "Unexpected test credentials")
native = (app / info["CFBundleExecutable"]).read_bytes()
require(b"X-Wishlist-Test" not in native, "Unexpected paired test gateway")
private_files = {".p8", ".cer", ".crt", ".der", ".pem", ".key", ".p12"}
require(not any(p.suffix.lower() in private_files for p in app.rglob("*")), "Unexpected certificate or key")
if not simulator:
    signed = plistlib.loads(subprocess.check_output(["codesign", "-d", "--xml", "--entitlements", "-", app]))
    profile = plistlib.loads(subprocess.check_output(["security", "cms", "-D", "-i", app / "embedded.mobileprovision"]))
    team = os.environ["TEAM_ID"]
    require(profile["TeamIdentifier"] == [team] and not profile.get("LocalProvision"), "Wrong team")
    require(os.environ["PHONE_UDID"] in profile["ProvisionedDevices"], "Missing registered device")
    require(profile["ExpirationDate"].replace(tzinfo=timezone.utc) > datetime.now(timezone.utc), "Expired profile")
    identifier = signed["application-identifier"]
    require(identifier == team + "." + bundle, "Unexpected application identifier")
    require(profile["ApplicationIdentifierPrefix"] == [team], "Unexpected signing prefix")
    # Xcode can use the team's wildcard profile for an app without extra
    # capabilities. The signature itself must still name this exact app.
    permitted = profile["Entitlements"]["application-identifier"]
    require(permitted in (identifier, team + ".*"), "Wrong profile")
    for permissions in (signed, profile["Entitlements"]):
        require(permissions["com.apple.developer.team-identifier"] == team, "Wrong signing team")
        require(permissions.get("get-task-allow") is True, "Expected development signing")
    require(set(signed.get("keychain-access-groups", [])) <= {identifier}, "Unexpected shared Keychain")
    groups = [f"group.{bundle}.share"] if mode == "device-daily" and os.environ.get("WISHLIST_SHARE_EXTENSION") == "1" else []
    require(signed.get("com.apple.security.application-groups", []) == groups, "Unexpected app groups")
    for field in ("com.apple.developer.associated-domains", "com.apple.developer.applesignin"):
        require(field not in signed, "Unexpected app capability")
    print("Development profile expires", profile["ExpirationDate"].date())
print("Verified owner build:", mode)
