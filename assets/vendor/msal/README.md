# MSAL Browser (vendored)

브라우저용 Microsoft 로그인 라이브러리예요. 빌드 도구가 없는 정적 사이트에서 클래식 `<script>` 로 불러 `window.msal` 을 써요
(`assets/js/shared/auth.js` 가 `assets/vendor/msal/msal-browser.min.js` 를 동적으로 불러와요).

| 항목 | 값 |
| --- | --- |
| 패키지 | [`@azure/msal-browser`](https://www.npmjs.com/package/@azure/msal-browser) **4.30.0** (`lts` 태그) |
| 파일 | `lib/msal-browser.min.js` (UMD, 전역 `msal`) — 332,695 B |
| SHA-256 | `2b580165064a6a4ec041ebd44832299172688a23a42c3b81d65314799dba04eb` |
| 출처 | npm 타르볼 `azure-msal-browser-4.30.0.tgz` (SHA-256 `4ea1ebea36aa4c4f0e003f25b39394eb2730170635a027a711f9880b1d1f7bc3`) 의 `package/lib/msal-browser.min.js` |
| 소스 | https://github.com/AzureAD/microsoft-authentication-library-for-js (`lib/msal-browser`) |
| 라이선스 | MIT — 같은 폴더의 `LICENSE` (타르볼의 `package/LICENSE` 그대로) |

## 왜 v4 인가요

`5.x` 는 모든 로그인 흐름에 "리디렉션 브리지" 페이지가 필요해서(COOP 대응) 빌드 단계가 없는 정적 사이트에는 맞지 않아요.
4.x LTS 는 스파이크(`docs/spikes/entra-external-id.md` §5)에서 redirect/popup 로그인을 실제로 확인했어요.

## 업데이트하거나 다시 확인하는 방법

```powershell
# 임시 폴더에서
npm pack @azure/msal-browser@4.30.0
tar -xzf azure-msal-browser-4.30.0.tgz
Get-FileHash package\lib\msal-browser.min.js -Algorithm SHA256   # 위 SHA-256 과 같아야 해요
```

버전을 올리면 이 파일의 버전/SHA-256/출처와 `LICENSE` 를 함께 바꾸고, 리디렉션/로그인 흐름을 다시 시험하세요.
`.gitattributes` 가 이 폴더를 `-text` 로 고정해서 줄바꿈 변환으로 해시가 달라지지 않아요.

내용을 직접 고치지 마세요(비밀 값도 넣지 마세요). 설정은 `window.HL_CONFIG.auth` 로만 해요 — [`docs/auth-entra.md`](../../../docs/auth-entra.md).
