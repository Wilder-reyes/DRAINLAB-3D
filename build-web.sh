#!/bin/sh
set -eu
cat release-parts/part-* > /tmp/drainlab-release.zip
echo '231ba2944b3aa0ccac2446be883be0ac1c35001318bc52eab5d703e23ed7f756  /tmp/drainlab-release.zip' | sha256sum -c -
unzip -q /tmp/drainlab-release.zip 'web/*' -d .
rm -f /tmp/drainlab-release.zip
