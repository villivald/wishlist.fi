// Display only. Keep the original URL intact for navigation, editing and sharing.
export function displayHost(host: string) {
  return host.replace(/^www\.(?=[^.]+\.[^.])/i, "");
}
