#!/bin/sh
set -eu

destination="${1:?Specify the empty security update root}"
runtime_base="${2:?Specify the selected runtime image root}"
shift 2
[ "$#" -gt 0 ] || {
	echo "Specify complete installed packages to export" >&2
	exit 1
}
mkdir -p "$destination/var/lib/dpkg/status.d"
cp "$runtime_base/var/lib/dpkg/status" "$destination/var/lib/dpkg/status"

for package in "$@"; do
	installed_version="$(dpkg-query -W -f='${Version}' "$package")"
	base_version="$(dpkg-query --admindir="$runtime_base/var/lib/dpkg" -W -f='${Version}' "$package")"
	dpkg --compare-versions "$installed_version" ge "$base_version"
	# Export the complete package, including symlinks, modules and notices.
	dpkg-query -L "$package" | while IFS= read -r file; do
		if [ -f "$file" ] || [ -L "$file" ]; then
			cp --parents -a "$file" "$destination"
		fi
	done
	record="$destination/var/lib/dpkg/status.d/$package"
	dpkg-query --status "$package" >"$record"
	# DHI supplies both inventories. Update both so neither retains a stale version.
	awk -v package="$package" 'BEGIN { RS=""; ORS="\n\n" }
		{ split($0, lines, "\n"); keep=1;
		  for (i in lines) if (lines[i] == "Package: " package) keep=0;
		  if (keep) print; }' "$destination/var/lib/dpkg/status" >"$destination/var/lib/dpkg/status.new"
	cat "$record" >>"$destination/var/lib/dpkg/status.new"
	printf '\n' >>"$destination/var/lib/dpkg/status.new"
	mv "$destination/var/lib/dpkg/status.new" "$destination/var/lib/dpkg/status"
done
