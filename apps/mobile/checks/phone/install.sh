#!/bin/bash
# Build the standalone test app without changing Expo's usual simulator target.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../../../.."
export DEVELOPER_DIR="${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}"
: "${TEAM_ID:?Select the iOS development team for Wishlist Sessions}"
: "${PHONE_UDID:?Select the iPhone from xcodebuild -showdestinations}"
: "${DEVICE_ID:?Select the paired iPhone from xcrun devicectl list devices}"
host="${PHONE_HOST:-$(ipconfig getifaddr en0)}"
dir="$PWD/.local/mobile/phone-sessions"
app="$dir/Build/Build/Products/Release-iphoneos/WishlistDev.app"

# CocoaPods expects one project in ios/. Keep the extra files there only
# during compilation and retain them in ignored local storage for diagnostics.
mkdir -p "$dir"
generated=(apps/mobile/ios/{Sessions,WishlistSessions.xcodeproj,WishlistSessions.xcworkspace})
for item in "${generated[@]}"; do
  if [[ -e "$item" ]]; then
    echo "Unexpected existing path: $item. Check the previous build before continuing." >&2
    exit 1
  fi
done
archive=$(mktemp -d "$dir/project.XXXXXX")
archive_sessions_project() {
  for item in "${generated[@]}"; do
    if [[ -e "$item" ]]; then mv "$item" "$archive/"; fi
  done
}
trap archive_sessions_project EXIT
export EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID="${WISHLIST_TEST_GOOGLE_IOS_CLIENT_ID:-}"
name="$host"
provisioning=(-allowProvisioningUpdates)
export EXPO_PUBLIC_TEST_LINKS=""
export EXPO_PUBLIC_APPLE_SIGN_IN=0
if [[ "${WISHLIST_TEST_TURNSTILE:-0}" == 1 ]]; then
  name="$(scutil --get LocalHostName | tr '[:upper:]' '[:lower:]').local"
fi
if [[ "${WISHLIST_TEST_CAPABILITIES:-0}" == 1 ]]; then
  export EXPO_PUBLIC_TEST_LINKS="wishlist-sessions-links-66.vercel.app"
  export EXPO_PUBLIC_APPLE_SIGN_IN=1
  provisioning+=(-allowProvisioningDeviceRegistration)
fi
GEM_HOME="$(brew --prefix cocoapods)/libexec" ruby apps/mobile/checks/phone/prepare.rb "$host" "$name"
export EXPO_PUBLIC_API_ORIGIN="https://$name:3019"
xcodebuild -workspace apps/mobile/ios/WishlistSessions.xcworkspace \
  -scheme WishlistSessions -configuration Release -destination "id=$PHONE_UDID" \
  -derivedDataPath "$dir/Build" "${provisioning[@]}" \
  DEVELOPMENT_TEAM="$TEAM_ID" CODE_SIGN_STYLE=Automatic build
codesign --verify --deep --strict "$app"
python3 apps/mobile/share/verify.py "$app" sessions
if [[ "${WISHLIST_TEST_CAPABILITIES:-0}" == 1 ]]; then
  python3 apps/mobile/checks/phone/verify-signing.py "$app" "$EXPO_PUBLIC_TEST_LINKS"
  grep -aFq "$EXPO_PUBLIC_TEST_LINKS" "$app/main.jsbundle"
fi
test "$(plutil -extract CFBundleIdentifier raw "$app/Info.plist")" = fi.wishlist.mobile.sessions
test "$(plutil -extract SessionsHost raw "$app/Info.plist")" = "$name"
grep -aFq "$EXPO_PUBLIC_API_ORIGIN" "$app/main.jsbundle"
if [[ -n "$EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID" ]]; then
  grep -aFq "$EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID" "$app/main.jsbundle"
  scheme=$(plutil -extract CFBundleURLTypes.0.CFBundleURLSchemes.0 raw "$app/Info.plist")
  test "$scheme" = "com.googleusercontent.apps.${EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID%%.*}"
fi
if [[ "${BUILD_ONLY:-0}" == 1 ]]; then exit 0; fi
xcrun devicectl device install app --device "$DEVICE_ID" "$app"
xcrun devicectl device process launch --device "$DEVICE_ID" fi.wishlist.mobile.sessions
