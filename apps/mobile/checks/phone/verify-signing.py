"""Check the signed Sessions app and Apple's embedded development profile."""

import os
import plistlib
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def read_plist(*command):
    return plistlib.loads(subprocess.check_output(command))


app = Path(sys.argv[1])
host = sys.argv[2]
team = os.environ["TEAM_ID"]
require(host == "wishlist-sessions-links-66.vercel.app", "Expected the test link host.")
signed = read_plist("codesign", "-d", "--xml", "--entitlements", "-", app)
profile = read_plist("security", "cms", "-D", "-i", app / "embedded.mobileprovision")
allowed = profile["Entitlements"]
require(not profile.get("LocalProvision"), "Still signed by a Personal Team.")
require(profile["TeamIdentifier"] == [team], "Unexpected provisioning team.")
require(os.environ["PHONE_UDID"] in profile["ProvisionedDevices"], "Wrong test phone.")
expires = profile["ExpirationDate"].replace(tzinfo=timezone.utc)
require(expires > datetime.now(timezone.utc), "Expired profile.")

identifier = signed["application-identifier"]
prefix, _, bundle = identifier.partition(".")
require(prefix in profile["ApplicationIdentifierPrefix"], "Unexpected app prefix.")
require(bundle == "fi.wishlist.mobile.sessions", "Wrong app identifier.")
for permissions in (signed, allowed):
    require(permissions["application-identifier"] == identifier, "Wrong profile for app.")
    require(permissions["com.apple.developer.team-identifier"] == team, "Wrong team.")
    require(permissions.get("get-task-allow") is True, "Expected development signing.")
    require(
        "Default" in permissions.get("com.apple.developer.applesignin", []),
        "Missing Sign in with Apple.",
    )

domains = "com.apple.developer.associated-domains"
domain = f"applinks:{host}"
require(signed.get(domains) == [domain], "Unexpected associated domains.")
require(
    allowed.get(domains) in ("*", ["*"], [domain]),
    "Missing Associated Domains in profile.",
)
print("Verified development signing, test phone, Apple sign-in and test links.")
