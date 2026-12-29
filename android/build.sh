#!/bin/sh
# APK 만들기. Gradle 없이 aapt2, javac, dx, zipalign, apksigner만 쓴다.
# 필요: ANDROID_JAR (API 34 프레임워크 jar), KEYSTORE, KEYSTORE_PASS_FILE (저장소에 올리지 않는다)
# Ubuntu: apt-get install aapt zipalign apksigner dalvik-exchange
# ANDROID_JAR: Maven Central의 org.robolectric:android-all:14-robolectric-10818077
set -e
cd "$(dirname "$0")"
: "${ANDROID_JAR:?}" "${KEYSTORE:?}" "${KEYSTORE_PASS_FILE:?}"
VERSION_CODE=10
VERSION_NAME=0.10
OUT=$(mktemp -d)
mkdir "$OUT/assets" "$OUT/gen" "$OUT/classes"
# app.html에 core.js, synth.js를 끼워 넣어 한 파일로 만든다
awk '/^<!--include .*-->$/{f="assets/"$2; sub(/-->$/,"",f); print "<script>"; while((getline l < f)>0) print l; print "</script>"; next} {print}' \
  assets/app.html | sed "s/@VERSION@/$VERSION_NAME/g" > "$OUT/assets/index.html"
cp assets/bridge.js "$OUT/assets/"
aapt2 compile --dir res -o "$OUT/res.zip"
aapt2 link -I "$ANDROID_JAR" --manifest AndroidManifest.xml --min-sdk-version 26 --target-sdk-version 34 \
  --version-code $VERSION_CODE --version-name $VERSION_NAME --java "$OUT/gen" -A "$OUT/assets" -o "$OUT/base.apk" "$OUT/res.zip"
javac -nowarn -encoding utf-8 -source 8 -target 8 -classpath "$ANDROID_JAR" -d "$OUT/classes" \
  $(find src "$OUT/gen" -name '*.java')
dalvik-exchange --dex --min-sdk-version=26 --output="$OUT/classes.dex" "$OUT/classes"
(cd "$OUT" && zip -q base.apk classes.dex)
zipalign -f 4 "$OUT/base.apk" "$OUT/aligned.apk"
apksigner sign --ks "$KEYSTORE" --ks-pass "file:$KEYSTORE_PASS_FILE" --min-sdk-version 26 \
  --out "$OUT/signed.apk" "$OUT/aligned.apk"
apksigner verify "$OUT/signed.apk"
# 파일 이름에 버전을 넣어 폰이 예전에 받은 파일을 열지 않게 한다
rm -f ../app/sound-explorer*.apk
cp "$OUT/signed.apk" "../app/sound-explorer-$VERSION_NAME.apk"
rm -rf "$OUT"
