#!/usr/bin/env bash
# Vektor GP — light Android shell APK without Gradle / Android SDK:
#   aapt2 (resources + manifest, against android.jar API 30), javac → dx (classes.dex), apk_sign_ts (zipalign + v1/v2/v3).
# Tools: TOOLS=<dir> with android-30.jar, dx-30.0.2.jar, node_modules (aaptjs3, apk_sign_ts). Web build: ../dist.
set -euo pipefail
cd "$(dirname "$0")"
TOOLS=${TOOLS:?TOOLS dir}
VERSION_CODE=${VERSION_CODE:-21}
VERSION_NAME=${VERSION_NAME:-3.0-v65}
AAPT2=$TOOLS/node_modules/aaptjs3/bin/x64/linux/aapt2
ANDROID_JAR=$TOOLS/android-30.jar
DX=$TOOLS/dex-tools-v2.4/lib/dx-30.0.2.jar
OUT=build; rm -rf $OUT; mkdir -p $OUT/classes $OUT/assets
# 1. resources
$AAPT2 compile --dir res -o $OUT/res.zip
# 2. assets: the web build at assets/public
cp -r ../dist $OUT/assets/public
# 3. manifest + resources + assets (already-compressed formats stored as they are)
$AAPT2 link -o $OUT/base.apk -I $ANDROID_JAR --manifest AndroidManifest.xml $OUT/res.zip -A $OUT/assets \
  --min-sdk-version 24 --target-sdk-version 33 --version-code $VERSION_CODE --version-name $VERSION_NAME \
  -0 png -0 jpg -0 jpeg -0 webp -0 glb -0 ktx2 -0 mp3 -0 ogg -0 m4a -0 woff2 -0 bin -0 wasm --auto-add-overlay
# 4. code
javac -source 8 -target 8 -bootclasspath $ANDROID_JAR -Xlint:-options -d $OUT/classes $(find src -name '*.java')
java -cp $DX com.android.dx.command.Main --dex --min-sdk-version=24 --output=$OUT/classes.dex $OUT/classes
(cd $OUT && zip -q -j base.apk classes.dex)
# 5. sign (key: keys/, created once)
if [ ! -f keys/key.pem ]; then
  mkdir -p keys
  openssl req -x509 -newkey rsa:2048 -nodes -keyout keys/key.pem -out keys/cert.pem -days 10000 -subj "/CN=Vektor GP/O=Vektor GP/C=UZ" 2>/dev/null
fi
cp tools/sign.mjs $TOOLS/sign.mjs
# every stored entry 4-byte aligned (apk_sign_ts aligns resources.arsc only), then v1/v2/v3 signatures
python3 tools/zipalign.py $OUT/base.apk $OUT/aligned.apk
node $TOOLS/sign.mjs $OUT/aligned.apk $OUT/VektorGP.apk keys/key.pem keys/cert.pem
ls -la $OUT/VektorGP.apk
