#!/bin/sh
set -eu

destination="${1:?Specify the empty runtime root}"
runtime_base="${2:?Specify the selected runtime image root}"
shift 2
[ "$#" -gt 0 ] || {
	echo "Specify native binaries to copy" >&2
	exit 1
}
mkdir -p "$destination/var/lib/dpkg/status.d"

copy_native_file() {
	runtime_source="$1"
	# Preserve the hardened runtime's existing libraries and package records.
	if [ -e "$runtime_base$runtime_source" ] || [ -L "$runtime_base$runtime_source" ]; then return; fi
	if [ -f "$destination$runtime_source" ]; then return; fi
	cp --parents -L "$runtime_source" "$destination"
	package_record="$(dpkg-query --search "$(readlink -f "$runtime_source")")"
	package="${package_record%%: /*}"
	package_name="${package%%:*}"
	if [ ! -f "$destination/var/lib/dpkg/status.d/$package_name" ]; then
		dpkg-query --status "$package" >"$destination/var/lib/dpkg/status.d/$package_name"
		cp --parents -L "/usr/share/doc/$package_name/copyright" "$destination"
	fi
}

# ldd lists the transitive dynamic-library closure on the build's native architecture.
# Retain their native scan metadata and notices, without a shell or package manager.
for binary in "$@"; do
	copy_native_file "$binary"
	ldd "$binary" | awk '/=> \// { print $3 } /^[[:space:]]*\// { print $1 }' |
		while IFS= read -r library; do
			runtime_library="$(readlink -f "$(dirname "$library")")/$(basename "$library")"
			copy_native_file "$runtime_library"
		done
done
cp --parents -r /usr/share/common-licenses "$destination"
