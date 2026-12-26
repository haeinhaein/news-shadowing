# 뉴스 쉐도잉

일본어 뉴스 영상을 문장 단위로 반복하고, 내 억양과 속도를 비교하는 웹앱입니다. 서버와 유료 기능이 없고, 대본·단어장·녹음은 쓰는 기기에만 저장됩니다.

- 로컬 실행: `python3 -m http.server 8000` 후 http://localhost:8000
- 테스트: `node --test tests/*.test.mjs`
- 배포: GitHub Pages (Deploy from a branch, `main`, `/ (root)`)

## 포함된 오픈소스

- `vendor/ja-accent`: [@yomiscript/ja-accent](https://github.com/receptron/yomiscript) 0.1.8 (Apache-2.0), jpreprocess 0.15.0의 WebAssembly. `dist/userdict.js`에 지명을 추가함
- `vendor/ja-dict`: NAIST-JDIC (`jpreprocess-naist-jdic` 0.15.0으로 빌드). 라이선스는 `vendor/ja-dict/NOTICE.txt`
- `joyo.js`: joyo-kanji 0.2.1 (MIT)
