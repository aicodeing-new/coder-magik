#!/bin/sh
set -eu

# Configure Ubuntu mirrors before installing startup dependencies.
apt_bootstrap_source=""
if [ "${1:-}" = beast04 ] && command -v apt-get >/dev/null 2>&1 && [ -r /etc/os-release ] && [ "$(id -u)" = 0 ]; then
	# shellcheck source=/dev/null
	. /etc/os-release
	case "${ID:-}:$(dpkg --print-architecture)" in
	ubuntu:amd64 | ubuntu:i386)
		if [ -n "${VERSION_CODENAME:-}" ]; then
			apt_mirror=${CODER_APT_MIRROR:-https://mirrors.ustc.edu.cn/ubuntu}
			apt_mirror=${apt_mirror%/}
			# Images without CA certificates can still authenticate packages with APT signatures.
			if [ ! -s /etc/ssl/certs/ca-certificates.crt ]; then
				apt_mirror=$(printf '%s' "$apt_mirror" | sed 's|^https://|http://|')
			fi
			for source in /etc/apt/sources.list /etc/apt/sources.list.d/*.list /etc/apt/sources.list.d/*.sources; do
				[ -f "$source" ] || continue
				if grep -Eq 'https?://([a-zA-Z0-9.-]*archive\.ubuntu\.com|security\.ubuntu\.com)/ubuntu' "$source"; then
					[ -e "$source.coder-original" ] || cp -p "$source" "$source.coder-original"
					sed -E -i "s#https?://([a-zA-Z0-9.-]*archive\.ubuntu\.com|security\.ubuntu\.com)/ubuntu/?#$apt_mirror/#g" "$source"
				fi
			done
			apt_bootstrap_dir=$(mktemp -d)
			chmod 0755 "$apt_bootstrap_dir"
			trap 'rm -rf "$apt_bootstrap_dir"' EXIT
			apt_bootstrap_source="$apt_bootstrap_dir/ubuntu.list"
			for suite in "$VERSION_CODENAME" "$VERSION_CODENAME-updates" "$VERSION_CODENAME-security"; do
				printf 'deb %s %s main restricted universe multiverse\n' "$apt_mirror" "$suite"
			done >"$apt_bootstrap_source"
			chmod 0644 "$apt_bootstrap_source"
			echo "Ubuntu APT mirror: $apt_mirror"
		fi
		;;
	esac
fi

workspace_apt() {
	if [ -n "$apt_bootstrap_source" ]; then
		apt-get -o "Dir::Etc::sourcelist=$apt_bootstrap_source" -o Dir::Etc::sourceparts=- -o Acquire::Retries=3 -o Acquire::http::Timeout=30 -o Acquire::https::Timeout=30 -o DPkg::Lock::Timeout=300 "$@"
	else
		apt-get -o Acquire::Retries=3 -o DPkg::Lock::Timeout=300 "$@"
	fi
}

# Run before the Coder Agent, so all startup scripts see their dependencies.
packages=""
for pair in 'ssh:openssh-client' 'git:git' 'python3:python3' 'curl:curl' 'tar:tar' 'openssl:openssl' 'sha256sum:coreutils' 'base64:coreutils' 'bash:bash' 'sudo:sudo' 'visudo:sudo' 'runuser:util-linux' 'useradd:passwd' 'usermod:passwd' 'groupadd:passwd' 'getent:libc-bin' 'find:findutils'; do
	tool=${pair%%:*}
	package=${pair#*:}
	if ! command -v "$tool" >/dev/null 2>&1; then
		packages="$packages $package"
	fi
done
if [ ! -s /etc/ssl/certs/ca-certificates.crt ]; then
	packages="$packages ca-certificates"
fi
if [ -n "$packages" ]; then
	if ! command -v apt-get >/dev/null 2>&1; then
		echo "Missing workspace tools:$packages. Use a Debian/Ubuntu image with apt-get, or preinstall these tools." >&2
		exit 1
	fi
	if [ "$(id -u)" != 0 ]; then
		echo "Workspace tool bootstrap needs root for apt-get." >&2
		exit 1
	fi
	echo "Installing missing workspace tools:$packages"
	export DEBIAN_FRONTEND=noninteractive
	workspace_apt update
	# Package names above are fixed tokens; intentional word splitting.
	# shellcheck disable=SC2086
	workspace_apt install -y --no-install-recommends $packages
fi

echo "Workspace tools are ready."
