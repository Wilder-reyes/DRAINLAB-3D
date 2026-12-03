set -eu
git init -q /tmp/recovered
git -C /tmp/recovered fetch --depth=1 https://github.com/Wilder-reyes/DRAINLAB-3D.git 6cf8e7b266f0b5d2830fcd8e36f8640a20b69339
test "$(git -C /tmp/recovered rev-parse FETCH_HEAD)" = "6cf8e7b266f0b5d2830fcd8e36f8640a20b69339"
git -C /tmp/recovered checkout -q FETCH_HEAD
cat /tmp/recovered/release-parts/part-* > /tmp/release.zip
echo '231ba2944b3aa0ccac2446be883be0ac1c35001318bc52eab5d703e23ed7f756  /tmp/release.zip' | sha256sum -c -
python3 -m zipfile -e /tmp/release.zip /tmp/release
python3 -m zipfile -e /tmp/release/runtime_data.zip /tmp/runtime
python3 -m venv /tmp/eoenv
/tmp/eoenv/bin/pip install --disable-pip-version-check 'numpy==2.3.5' 'rasterio==1.5.0' 'requests==2.32.5'
/tmp/eoenv/bin/python persistence.py