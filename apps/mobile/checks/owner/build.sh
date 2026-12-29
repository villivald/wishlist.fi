#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/../../../.."
export DEVELOPER_DIR="${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}"
mode="${1:-simulator}"
case "$mode" in
  simulator|simulator-create|simulator-daily)
    destination="generic/platform=iOS Simulator"
    sdk=iphonesimulator
    signing=(ARCHS=arm64 ONLY_ACTIVE_ARCH=YES)
    ;;
  device|device-create|device-daily)
    : "${TEAM_ID:?Select the enrolled development team}"
    : "${PHONE_UDID:?Select the registered owner phone}"
    destination="generic/platform=iOS"
    sdk=iphoneos
    signing=(-allowProvisioningUpdates DEVELOPMENT_TEAM="$TEAM_ID" CODE_SIGN_STYLE=Automatic)
    ;;
  *) echo 'Use simulator or device, optionally suffixed with -create or -daily.' >&2; exit 1 ;;
esac
# Reuse compiled simulator dependencies. Preserve the verified read-only device build.
out="$PWD/.local/mobile/owner/${mode/simulator-*/simulator}"
mkdir -p "$out"
generated=(apps/mobile/ios/{Owner,WishlistOwner.xcodeproj,WishlistOwner.xcworkspace})
for item in "${generated[@]}"; do
  if [[ -e "$item" ]]; then echo "Unexpected existing path: $item" >&2; exit 1; fi
done
archive=$(mktemp -d "$out/project.XXXXXX")
archive_owner_project() {
  for item in "${generated[@]}"; do
    if [[ -e "$item" ]]; then mv "$item" "$archive/"; fi
  done
}
trap archive_owner_project EXIT
export EXPO_NO_DOTENV=1 EXPO_PUBLIC_API_ORIGIN="" EXPO_PUBLIC_TEST_LINKS="" EXPO_PUBLIC_APPLE_SIGN_IN=0 EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID=""
GEM_HOME="$(brew --prefix cocoapods)/libexec" ruby apps/mobile/checks/owner/prepare.rb "$mode"
xcodebuild -workspace apps/mobile/ios/WishlistOwner.xcworkspace \
  -scheme WishlistOwner -configuration Release -destination "$destination" \
  -derivedDataPath "$out" "${signing[@]}" build
app="$out/Build/Products/Release-$sdk/WishlistDev.app"
codesign --verify --deep --strict "$app"
python3 apps/mobile/checks/owner/verify.py "$app" "$mode"
python3 apps/mobile/share/verify.py "$app" "$mode"
