#!/usr/bin/env bash
# Published at https://tell-tail.dev/install.sh by the website build.
set -euo pipefail

fail() {
  printf 'Tell-Tail installer: %s\n' "$*" >&2
  exit 1
}

install_tell_tail() (
  local version='{{tellTailVersion}}'
  local release='{{tellTailReleaseUrl}}'
  local os arch target mac_version
  os=$(uname -s)
  arch=$(uname -m)
  case "$os" in
    Darwin)
      # Rosetta reports x86_64 even though the Mac can run the arm64 binary.
      if [[ "$arch" == x86_64 && "$(sysctl -in sysctl.proc_translated 2>/dev/null)" == 1 ]]; then
        arch=arm64
      fi
      [[ "$arch" == arm64 ]] || fail "The macOS binary requires an Apple Silicon Mac."
      mac_version=$(sw_vers -productVersion)
      [[ ${mac_version%%.*} -ge 14 ]] || fail "Tell-Tail requires macOS 14 or later."
      target=aarch64-apple-darwin
      ;;
    Linux)
      case "$arch" in
        x86_64) target=x86_64-unknown-linux-musl ;;
        aarch64|arm64) target=aarch64-unknown-linux-musl ;;
        *) fail "Unsupported Linux architecture: $arch. Use x86_64 or ARM64." ;;
      esac
      ;;
    *) fail "Unsupported operating system: $os. Use macOS or Linux." ;;
  esac

  local package="tell-tail-$version-$target"
  local archive="$package.tar.gz"
  local bin_dir="$HOME/.local/bin"
  local destination="$bin_dir/tell-tail"
  [[ ! -d "$destination" ]] || fail "$destination is a directory."
  mkdir -p "$bin_dir"
  # Stage on the destination filesystem so an upgrade ends in one atomic rename.
  local staging
  staging=$(mktemp -d "$bin_dir/.tell-tail.XXXXXXXX")
  trap 'rm -rf -- "$staging"' EXIT
  trap 'exit 1' HUP INT TERM

  local -a curl_args=(--fail --silent --show-error --location --proto '=https' --proto-redir '=https')
  printf 'Downloading Tell-Tail %s for %s…\n' "$version" "$target"
  curl "${curl_args[@]}" --output "$staging/SHA256SUMS" "$release/SHA256SUMS"
  curl "${curl_args[@]}" --output "$staging/$archive" "$release/$archive"

  local expected actual
  expected=$(awk -v name="$archive" '$2 == name {print $1}' "$staging/SHA256SUMS")
  [[ "$expected" =~ ^[0-9a-f]{64}$ ]] || fail "Missing or invalid SHA-256 for $archive."
  if command -v sha256sum >/dev/null 2>&1; then
    actual=$(sha256sum < "$staging/$archive")
  else
    actual=$(shasum -a 256 < "$staging/$archive")
  fi
  [[ "${actual%% *}" == "$expected" ]] || fail "SHA-256 mismatch for $archive."

  tar -xzOf "$staging/$archive" "$package/tell-tail" > "$staging/tell-tail"
  chmod 755 "$staging/tell-tail"
  mv -f "$staging/tell-tail" "$destination"
  printf 'Installed Tell-Tail %s at %s\n' "$version" "$destination"
  if [[ "$(command -v tell-tail || true)" != "$destination" ]]; then
    printf 'To use this binary in your shell, run:\n  export PATH="$HOME/.local/bin:$PATH"\n'
  fi
  local demo_command=ai
  if [[ "$version" == 0.5.0 ]]; then
    demo_command=desktop
  fi
  printf 'Try the demo: ~/.local/bin/tell-tail %s --demo --open\n' "$demo_command"
)

# A piped download must reach this line before the install starts.
install_tell_tail
