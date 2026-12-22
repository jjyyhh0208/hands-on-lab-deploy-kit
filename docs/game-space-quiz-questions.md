# 챌린지 14 · 오락실 전투기 퀴즈 — 문제 은행 (개념 문제)

> 이 파일은 `node tools/game/build-space-quiz.mjs` 가 `tools/game/space-quiz-bank.mjs` 에서 만들어요. 직접 고치지 마세요.
> 사이트에는 올라가지 않아요(정답 표예요). 정답 키는 `api/src/game-keys/ch-copilot-quiz-space.json` 에만 있어요.

- 문제 23개(id 91~113) 중 도전마다 서버가 10개를 무작위로 뽑아요(보기마다 2개씩).
- 정답 수: Copilot 5 · Code 5 · Cowork 3 · Autopilot 5 · Copilot Studio 5
- 문제는 "이런 일에는 무엇을 쓰나요"(여러 이름이 할 수 있는 일)가 아니라 **"이 개념·정의는 어느 이름인가요"** 예요. 다섯 이름 중 **정답 하나에만 참인 것**만 썼고, 문제마다 나머지 네 이름이 아닌 근거를 아래에 남겼어요.
- 근거는 Microsoft Learn 문서예요(2026년 11월~12월 확인, 각 쪽의 날짜는 쪽 자체의 `ms.date`). 우리 랩은 근거로 쓰지 않았어요.
- 근거 확인: 2026-12-02 에 `node tools/game/verify-space-sources.mjs` 로 Microsoft Learn 39쪽을 실제로 열어서, 원문 인용 96개가 쪽에 그대로 있고 "문서에 없음" 86개가 그 이름 문서 전체에 없는 것을 확인했어요.
- 근거 강도 — **직접 "아니다"**: 문서가 그 이름은 못 한다/다르다고 직접 적었어요 · **역할 정의가 다름**: 문서가 그 이름을 다른 역할·방식으로 정의해요 · **지원 목록에 없음**: 그 이름 문서 전체(위 쪽들)에 그 기능이 없어요(문서에 없다는 뜻이지 못 한다고 적었다는 뜻은 아니에요). 이 문서의 "없음" 확인은 `tools/game/space-quiz-bank.mjs` 의 SCOPES 에 적은 쪽들 안에서만이에요.
- 전체 근거 강도 합계(문제 23개 × 다른 이름 4개 = 92개): 직접 "아니다" 9 · 역할 정의가 다름 43 · 지원 목록에 없음 40
- Code · Autopilot 은 2026년 11월 기준 Frontier(미리 보기)예요. 이름과 기능이 바뀔 수 있어서 시작 화면에 기준 날짜를 적었어요.

## 한눈에 보기

| id | 정답 | 문제 | 근거 강도(직접 · 역할 · 없음) |
| --- | --- | --- | --- |
| 91 | **Autopilot** | 두 번째 AI가 내 요청과 비교해서, 맞는 행동은 승인 없이 실행하게 하는 것은? | 1 · 1 · 2 |
| 92 | **Copilot** | Word·Excel·PowerPoint 같은 Office 앱 안에서 바로 불러 쓰는 AI는? | 1 · 3 · 0 |
| 93 | **Copilot Studio** | 끌어다 놓는 화면으로 AI 도우미와 자동화를 만드는, 코드가 거의 필요 없는 도구는? | 0 · 1 · 3 |
| 94 | **Cowork** | 메일 보내기 같은 행동 전에 위험 수준을 보여 주며 내 승인을 먼저 받는 것은? | 1 · 2 · 1 |
| 95 | **Code** | 내 컴퓨터의 프로젝트 폴더에서도, 클라우드에서도 돌릴 수 있는 것은? | 2 · 1 · 1 |
| 96 | **Copilot Studio** | 고객 문의에 전화·채팅으로 답하고 사람 상담원에게 넘기는 AI 도우미를 만드는 도구는? | 0 · 2 · 2 |
| 97 | **Autopilot** | 일이 끝나거나 내 판단이 필요하면 Teams 1:1 채팅으로 알리고 승인을 묻는 것은? | 0 · 2 · 2 |
| 98 | **Code** | 내 컴퓨터에서 돌 때 허용한 폴더와 주소만 쓰게 막는 '샌드박스'가 있는 것은? | 1 · 1 · 2 |
| 99 | **Copilot** | 한 번의 대화 안에서 몇 초~몇 분 만에 한 가지 일을 빠르게 도와주는 것은? | 1 · 3 · 0 |
| 100 | **Cowork** | 일하는 중 '이번 단계까지만 하고 멈춤'과 '즉시 멈춤'을 고를 수 있는 것은? | 0 · 2 · 2 |
| 101 | **Copilot Studio** | 자동화 흐름을 혼자 돌리거나, AI 도우미의 도구로 붙여 결과를 돌려받게 하는 도구는? | 0 · 3 · 1 |
| 102 | **Copilot** | Outlook 에서 쓰던 메일의 명확성·감정·말투를 코칭 팁으로 알려 주는 것은? | 0 · 1 · 3 |
| 103 | **Code** | GitHub 에 연결해 브랜치·커밋·풀 리퀘스트(변경 제안) 초안까지 만드는 것은? | 1 · 1 · 2 |
| 104 | **Autopilot** | 한 사람에 하나만 만들고, 자기 이름·이메일 주소가 있어 내 일과 구분되는 것은? | 0 · 3 · 1 |
| 105 | **Copilot Studio** | AI 도우미를 고객이 쓰는 웹사이트나 모바일 앱에 올려(게시) 쓰게 하는 도구는? | 0 · 3 · 1 |
| 106 | **Copilot** | Teams 회의에서 말한 내용을 글로 옮겨 적고(전사) 할 일을 정리해 주는 것은? | 0 · 2 · 2 |
| 107 | **Code** | 작업 방식을 '함께 진행·먼저 계획·자동 진행' 중에서 고르는 것은? | 0 · 2 · 2 |
| 108 | **Autopilot** | 만들 때 내 최근 업무에서 알아낸 사람·맡은 일·반복 약속을 먼저 보여 주는 것은? | 0 · 2 · 2 |
| 109 | **Cowork** | 메일이 오거나 Teams 에서 내가 언급되면 시작하되, 초안만 만들고 승인을 받는 것은? | 1 · 1 · 2 |
| 110 | **Copilot** | Edge 오른쪽 위 아이콘으로 열어, 보고 있는 웹사이트를 요약해 주는 것은? | 0 · 2 · 2 |
| 111 | **Copilot Studio** | AI 도우미가 일하는 엔진을 업무용·고객 응대용·규칙 기반 중에서 고르는 도구는? | 0 · 3 · 1 |
| 112 | **Code** | 정해 둔 프로젝트 폴더 밖이나 터미널 명령(컴퓨터에 글자로 내리는 명령)을 쓰기 전에 승인을 묻는 것은? | 0 · 2 · 2 |
| 113 | **Autopilot** | 내 Microsoft 365 프로필의 '비서(Assistant)' 칸에 지정할 수 있는 AI는? | 0 · 0 · 4 |

## 문제별 근거

### 91 · 정답 Autopilot

- **문제**: 두 번째 AI가 내 요청과 비교해서, 맞는 행동은 승인 없이 실행하게 하는 것은?
- **화면에 나오는 해설** (맞혀도 · 틀려도 서버가 보내요): Autopilot 은 시키지 않아도 계속 챙겨 주는 나만의 AI 동료예요. / 두 번째 AI가 행동마다 내 요청과 비교해요. 맞으면 바로 실행해요. / 맞지 않거나 확인이 안 되면 내게 승인 카드가 와요.
- **정답이 되는 근거** (Autopilot)
  - "Autopilot uses a second AI model that reviews Autopilot's actions before they run. It compares each action with what you asked for" — [How Autopilot reviews actions](https://learn.microsoft.com/en-us/copilot/autopilot/approval) (2026-11-10)
  - "If the action matches your request, it runs without an approval request." — [How Autopilot reviews actions](https://learn.microsoft.com/en-us/copilot/autopilot/approval) (2026-11-10)
- **다른 네 이름이 아닌 근거**

| 이름 | 근거 강도 | 이유 | 원문 인용 · 쪽 | 문서에 없음 (그 이름 문서 전체) |
| --- | --- | --- | --- | --- |
| Copilot | 지원 목록에 없음 | Copilot 는 질문에 답하고 초안을 주는 채팅이라 스스로 행동을 실행하지 않아요. | 정의: "It provides a secure, enterprise-ready AI chat that primarily uses web data and has limited use of organizational content." — [What is Microsoft Copilot?](https://learn.microsoft.com/en-us/copilot/plan/copilot-overview) (2026-11-30) | "second AI model" 없음 (1쪽 확인) |
| Code | 역할 정의가 다름 | Code 는 폴더 밖·네트워크·터미널 명령 앞에서 사용자에게 직접 승인을 물어요. | "Copilot Code asks for your approval before it reaches outside that folder, makes a network connection, or runs a terminal command." — [Copilot Code overview (Frontier)](https://learn.microsoft.com/en-us/copilot/code/overview) (2026-11-12) | "second AI model" 없음 (9쪽 확인) |
| Cowork | 직접 "아니다" | Cowork 는 민감한 행동을 사용자 승인 없이는 하지 않아요. | "Cowork doesn't take actions without your approval." — [Get started with Copilot Cowork](https://learn.microsoft.com/en-us/copilot/cowork/get-started) (2026-09-14) | "second AI model" 없음 (12쪽 확인) |
| Copilot Studio | 지원 목록에 없음 | Copilot Studio 는 AI 도우미를 만드는 도구이고, 이런 자동 검토 기능은 문서에 없어요. | 정의: "Microsoft Copilot Studio is a graphical, low-code studio for building and managing AI-powered agents and workflows." — [Copilot Studio overview](https://learn.microsoft.com/en-us/microsoft-copilot-studio/fundamentals-what-is-copilot-studio) (2026-10-27) | "second AI model" 없음 (6쪽 확인) |

### 92 · 정답 Copilot

- **문제**: Word·Excel·PowerPoint 같은 Office 앱 안에서 바로 불러 쓰는 AI는?
- **화면에 나오는 해설** (맞혀도 · 틀려도 서버가 보내요): Copilot 은 질문하면 바로 답과 초안을 주는 AI 채팅이에요. / Word·Excel·PowerPoint·OneNote 같은 앱 안에서 바로 불러 쓸 수 있어요. / Word 에서는 문서 초안 쓰기·다시 쓰기·요약을 도와줘요.
- **정답이 되는 근거** (Copilot)
  - "Microsoft 365 apps (Word, Excel, PowerPoint, and OneNote)" — [What is Microsoft Copilot?](https://learn.microsoft.com/en-us/copilot/plan/copilot-overview) (2026-11-30)
  - "Word: Draft, rewrite, and summarize documents" — [What is Microsoft Copilot?](https://learn.microsoft.com/en-us/copilot/plan/copilot-overview) (2026-11-30)
- **다른 네 이름이 아닌 근거**

| 이름 | 근거 강도 | 이유 | 원문 인용 · 쪽 | 문서에 없음 (그 이름 문서 전체) |
| --- | --- | --- | --- | --- |
| Code | 역할 정의가 다름 | Code 는 Office 앱이 아니라 Copilot 앱의 Code 탭에서 쓰는 소프트웨어 만들기 도구예요. | "Copilot Code is a separate tab in the Microsoft Copilot app, alongside Home." — [Copilot Code overview (Frontier)](https://learn.microsoft.com/en-us/copilot/code/overview) (2026-11-12) | "PowerPoint" · "Excel" 없음 (9쪽 확인) |
| Cowork | 역할 정의가 다름 | Cowork 는 OneDrive·SharePoint 에 있는 파일을 대신 만들고 고쳐요. Office 앱 안에서 쓰는 게 아니에요. | "Cowork can edit existing Word, Excel, and PowerPoint files stored in OneDrive or SharePoint." — [Copilot Cowork common questions](https://learn.microsoft.com/en-us/copilot/cowork/cowork-faq) (2026-11-16) |  |
| Autopilot | 직접 "아니다" | Autopilot 문서는 Office 앱 안의 기능이 곧 Autopilot 기능은 아니라고 못박아요. | "Office integration in Copilot doesn't mean every Office capability is available in Autopilot." — [Autopilot (Frontier) FAQ](https://learn.microsoft.com/en-us/copilot/autopilot/faq) (2026-11-17) |  |
| Copilot Studio | 역할 정의가 다름 | Copilot Studio 는 AI 도우미를 만드는 웹 도구예요. | "Access Copilot Studio as a standalone web app" — [Copilot Studio overview](https://learn.microsoft.com/en-us/microsoft-copilot-studio/fundamentals-what-is-copilot-studio) (2026-10-27) | "PowerPoint" · "Excel" 없음 (6쪽 확인) |

### 93 · 정답 Copilot Studio

- **문제**: 끌어다 놓는 화면으로 AI 도우미와 자동화를 만드는, 코드가 거의 필요 없는 도구는?
- **화면에 나오는 해설** (맞혀도 · 틀려도 서버가 보내요): Copilot Studio 는 AI 도우미(에이전트)를 직접 만들어 게시하는 곳이에요. / 코드를 거의 쓰지 않는 도구라서, 끌어다 놓는 화면으로 만들어요. / 자동화 흐름은 해야 할 일을 순서대로 이어 놓은 거예요.
- **정답이 되는 근거** (Copilot Studio)
  - "Microsoft Copilot Studio is a graphical, low-code studio for building and managing AI-powered agents and workflows." — [Copilot Studio overview](https://learn.microsoft.com/en-us/microsoft-copilot-studio/fundamentals-what-is-copilot-studio) (2026-10-27)
  - "A workflow is an automation you build with a drag-and-drop designer." — [Copilot Studio overview](https://learn.microsoft.com/en-us/microsoft-copilot-studio/fundamentals-what-is-copilot-studio) (2026-10-27)
- **다른 네 이름이 아닌 근거**

| 이름 | 근거 강도 | 이유 | 원문 인용 · 쪽 | 문서에 없음 (그 이름 문서 전체) |
| --- | --- | --- | --- | --- |
| Copilot | 역할 정의가 다름 | Copilot 문서는 도우미를 만드는 low-code 도구를 Copilot Studio 로 따로 소개해요. | "Microsoft Copilot Studio : is a low-code graphical tool that you can use to create agents and connect to other data sources." — [What is Microsoft Copilot?](https://learn.microsoft.com/en-us/copilot/plan/copilot-overview) (2026-11-30) |  |
| Code | 지원 목록에 없음 | Code 는 말로 설명해 소프트웨어를 만들어 줘요. 끌어다 놓는 디자이너가 없어요. | 정의: "turns what you describe into working software" — [Copilot Code overview (Frontier)](https://learn.microsoft.com/en-us/copilot/code/overview) (2026-11-12) | "designer" 없음 (9쪽 확인) |
| Cowork | 지원 목록에 없음 | Cowork 는 일을 대신 처리해 줘요. 끌어다 놓는 디자이너가 없어요. | 정의: "Microsoft Copilot Cowork can carry out tasks on your behalf." — [Copilot Cowork overview](https://learn.microsoft.com/en-us/copilot/cowork/) (2026-11-17) | "designer" 없음 (12쪽 확인) |
| Autopilot | 지원 목록에 없음 | Autopilot 은 내 일을 대신 챙기는 에이전트예요. 끌어다 놓는 디자이너가 없어요. | 정의: "Autopilot is a constant, cloud-based agent in Microsoft Copilot." — [Autopilot (Frontier) overview](https://learn.microsoft.com/en-us/copilot/autopilot/overview) (2026-11-10) | "designer" 없음 (11쪽 확인) |

### 94 · 정답 Cowork

- **문제**: 메일 보내기 같은 행동 전에 위험 수준을 보여 주며 내 승인을 먼저 받는 것은?
- **화면에 나오는 해설** (맞혀도 · 틀려도 서버가 보내요): Cowork 는 맡긴 일을 여러 단계로 나눠 대신 처리해 주는 곳이에요. / 메일 보내기·Teams 글 올리기 같은 민감한 행동 전에 승인을 받아요. / 중간·높은 위험 행동에는 위험 수준 표시가 함께 나와요.
- **정답이 되는 근거** (Cowork)
  - "Cowork asks for your permission before taking sensitive actions, with a risk level indicator for medium and high risk actions." — [Copilot Cowork overview](https://learn.microsoft.com/en-us/copilot/cowork/) (2026-11-17)
- **다른 네 이름이 아닌 근거**

| 이름 | 근거 강도 | 이유 | 원문 인용 · 쪽 | 문서에 없음 (그 이름 문서 전체) |
| --- | --- | --- | --- | --- |
| Copilot | 역할 정의가 다름 | Copilot 는 질문에 답하고 초안을 줄 뿐, 메일을 대신 보내지 않아요. | "Copilot Chat helps you think through your work, supports fast, single-step inputs, and generates output for you to act on." — [Copilot Cowork common questions](https://learn.microsoft.com/en-us/copilot/cowork/cowork-faq) (2026-11-16) | "risk level" 없음 (1쪽 확인) |
| Code | 역할 정의가 다름 | Code 는 폴더 밖·네트워크·터미널 명령 앞에서 승인을 물어요. 위험 수준 표시는 문서에 없어요. | "Copilot Code asks for your approval before it reaches outside that folder, makes a network connection, or runs a terminal command." — [Copilot Code overview (Frontier)](https://learn.microsoft.com/en-us/copilot/code/overview) (2026-11-12) | "risk level" 없음 (9쪽 확인) |
| Autopilot | 직접 "아니다" | Autopilot 은 요청과 맞는 행동은 승인 없이 실행하고, 맞지 않을 때만 승인 카드를 보내요. | "If the action matches your request, it runs without an approval request." — [How Autopilot reviews actions](https://learn.microsoft.com/en-us/copilot/autopilot/approval) (2026-11-10) | "risk level" 없음 (11쪽 확인) |
| Copilot Studio | 지원 목록에 없음 | Copilot Studio 는 AI 도우미를 만드는 도구이고, 위험 수준 승인 창은 문서에 없어요. | 정의: "Microsoft Copilot Studio is a graphical, low-code studio for building and managing AI-powered agents and workflows." — [Copilot Studio overview](https://learn.microsoft.com/en-us/microsoft-copilot-studio/fundamentals-what-is-copilot-studio) (2026-10-27) | "risk level" 없음 (6쪽 확인) |

### 95 · 정답 Code

- **문제**: 내 컴퓨터의 프로젝트 폴더에서도, 클라우드에서도 돌릴 수 있는 것은?
- **화면에 나오는 해설** (맞혀도 · 틀려도 서버가 보내요): Code 는 말로 설명하면 앱·대시보드·스크립트를 만들어 주는 곳이에요. / 내 컴퓨터(로컬)의 폴더에서 돌릴지, 클라우드에서 돌릴지 고를 수 있어요. / 클라우드는 인터넷 위의 격리된 작업 공간이에요.
- **정답이 되는 근거** (Code)
  - "On your own device, in a project folder you choose." — [Copilot Code overview (Frontier)](https://learn.microsoft.com/en-us/copilot/code/overview) (2026-11-12)
  - "In a secure, isolated environment in the cloud." — [Copilot Code overview (Frontier)](https://learn.microsoft.com/en-us/copilot/code/overview) (2026-11-12)
- **다른 네 이름이 아닌 근거**

| 이름 | 근거 강도 | 이유 | 원문 인용 · 쪽 | 문서에 없음 (그 이름 문서 전체) |
| --- | --- | --- | --- | --- |
| Copilot | 지원 목록에 없음 | Copilot 는 앱·웹·모바일에서 쓰는 채팅이고, 프로젝트 폴더에서 돌리는 기능이 없어요. | 정의: "It provides a secure, enterprise-ready AI chat that primarily uses web data and has limited use of organizational content." — [What is Microsoft Copilot?](https://learn.microsoft.com/en-us/copilot/plan/copilot-overview) (2026-11-30) | "project folder" 없음 (1쪽 확인) |
| Cowork | 직접 "아니다" | Cowork 는 내 컴퓨터에 저장된 파일을 열거나 고칠 수 없어요. OneDrive·SharePoint 의 파일만 다뤄요. | "Cowork can't access or edit files stored locally on your device. It works with files in OneDrive and SharePoint." — [Copilot Cowork common questions](https://learn.microsoft.com/en-us/copilot/cowork/cowork-faq) (2026-11-16) | "project folder" 없음 (12쪽 확인) |
| Autopilot | 직접 "아니다" | Autopilot 은 자기 클라우드 컴퓨터에서만 일하고, 내 컴퓨터의 폴더·앱에는 닿지 않아요. | "Autopilot's cloud computer is separate from your local device, and Autopilot can't access your local folders or apps." — [Autopilot (Frontier) requirements](https://learn.microsoft.com/en-us/copilot/autopilot/requirements) (2026-11-17) | "project folder" 없음 (11쪽 확인) |
| Copilot Studio | 역할 정의가 다름 | Copilot Studio 는 웹 브라우저에서 쓰는 도구예요. | "Access Copilot Studio as a standalone web app" — [Copilot Studio overview](https://learn.microsoft.com/en-us/microsoft-copilot-studio/fundamentals-what-is-copilot-studio) (2026-10-27) | "project folder" 없음 (6쪽 확인) |

### 96 · 정답 Copilot Studio

- **문제**: 고객 문의에 전화·채팅으로 답하고 사람 상담원에게 넘기는 AI 도우미를 만드는 도구는?
- **화면에 나오는 해설** (맞혀도 · 틀려도 서버가 보내요): Copilot Studio 는 AI 도우미(에이전트)를 직접 만들어 게시하는 곳이에요. / 고객 응대용 엔진을 고르면 전화·채팅으로 답하고 사람 상담원에게 넘겨요. / 엔진은 도우미가 일하는 방식이에요.
- **정답이 되는 근거** (Copilot Studio)
  - "The Customer Conversation harness for agents that answer questions and resolve issues for customers over voice and chat." — [Copilot Studio overview](https://learn.microsoft.com/en-us/microsoft-copilot-studio/fundamentals-what-is-copilot-studio) (2026-10-27)
  - "If the agent can't resolve a request, it can escalate the conversation to a human representative through a defined path." — [Copilot Studio overview](https://learn.microsoft.com/en-us/microsoft-copilot-studio/fundamentals-what-is-copilot-studio) (2026-10-27)
- **다른 네 이름이 아닌 근거**

| 이름 | 근거 강도 | 이유 | 원문 인용 · 쪽 | 문서에 없음 (그 이름 문서 전체) |
| --- | --- | --- | --- | --- |
| Copilot | 지원 목록에 없음 | Copilot 는 일하는 사람이 쓰는 AI 채팅이에요. 고객 응대 도우미를 만드는 도구가 아니에요. | 정의: "It provides a secure, enterprise-ready AI chat that primarily uses web data and has limited use of organizational content." — [What is Microsoft Copilot?](https://learn.microsoft.com/en-us/copilot/plan/copilot-overview) (2026-11-30) | "human representative" 없음 (1쪽 확인) |
| Code | 지원 목록에 없음 | Code 는 앱·대시보드를 만드는 도구이고, 상담원 인계 기능은 문서에 없어요. | 정의: "turns what you describe into working software" — [Copilot Code overview (Frontier)](https://learn.microsoft.com/en-us/copilot/code/overview) (2026-11-12) | "human representative" 없음 (9쪽 확인) |
| Cowork | 역할 정의가 다름 | Cowork 는 일하는 사람의 Microsoft 365 업무를 대신 처리해요. 고객 응대용이 아니에요. | "Cowork is designed for information workers who use Microsoft 365 and want to delegate multi-step tasks." — [Application card: Microsoft Copilot Cowork](https://learn.microsoft.com/en-us/copilot/cowork/responsible-ai/copilot-cowork-application-card) (2026-11-04) | "human representative" 없음 (12쪽 확인) |
| Autopilot | 역할 정의가 다름 | Autopilot 은 한 사람의 일을 챙기는 나만의 에이전트예요. 고객 응대용이 아니에요. | "Autopilot is designed for information workers delegating work across Microsoft 365." — [Application card Autopilot (Frontier)](https://learn.microsoft.com/en-us/copilot/autopilot/microsoft-autopilot-application-card) (2026-11-17) | "human representative" 없음 (11쪽 확인) |

### 97 · 정답 Autopilot

- **문제**: 일이 끝나거나 내 판단이 필요하면 Teams 1:1 채팅으로 알리고 승인을 묻는 것은?
- **화면에 나오는 해설** (맞혀도 · 틀려도 서버가 보내요): Autopilot 은 시키지 않아도 계속 챙겨 주는 나만의 AI 동료예요. / Teams 의 나와 단둘이 하는 1:1 채팅으로 진행 상황·질문·승인 카드를 보내요. / Copilot 앱에서 시킨 일이면 승인 카드가 앱에도 같이 떠요.
- **정답이 되는 근거** (Autopilot)
  - "Autopilot uses a private one-on-one chat with you for updates, questions, and decisions that need your context or approval." — [Get started with Autopilot (Frontier)](https://learn.microsoft.com/en-us/copilot/autopilot/get-started) (2026-11-10)
  - "An approval card appears in your one-on-one Teams chat with Autopilot." — [How Autopilot reviews actions](https://learn.microsoft.com/en-us/copilot/autopilot/approval) (2026-11-10)
- **다른 네 이름이 아닌 근거**

| 이름 | 근거 강도 | 이유 | 원문 인용 · 쪽 | 문서에 없음 (그 이름 문서 전체) |
| --- | --- | --- | --- | --- |
| Copilot | 지원 목록에 없음 | Copilot 는 내가 열어서 묻는 채팅이에요. 먼저 알려 주고 승인을 묻는 1:1 채팅 문서가 없어요. | 정의: "It provides a secure, enterprise-ready AI chat that primarily uses web data and has limited use of organizational content." — [What is Microsoft Copilot?](https://learn.microsoft.com/en-us/copilot/plan/copilot-overview) (2026-11-30) | "one-on-one" 없음 (1쪽 확인) |
| Code | 역할 정의가 다름 | Code 의 승인 요청은 자동화의 "동의 대기" 상태에서 채팅으로 열어 처리해요. | "The run's status changes to Waiting for consent. Open the automation and select Open as Chat to review and approve the request." — [Copilot Code common questions (Frontier)](https://learn.microsoft.com/en-us/copilot/code/code-faq) (2026-11-12) | "one-on-one" 없음 (9쪽 확인) |
| Cowork | 역할 정의가 다름 | Cowork 의 승인은 대화 안에 뜨는 승인 창에서 해요. | "When you need an approval, a dialog appears with the details of the action Cowork wants to take." — [Use Copilot Cowork](https://learn.microsoft.com/en-us/copilot/cowork/use-cowork) (2026-11-25) | "one-on-one" 없음 (12쪽 확인) |
| Copilot Studio | 지원 목록에 없음 | Copilot Studio 는 도우미를 만드는 도구이고, 이런 1:1 승인 카드는 문서에 없어요. | 정의: "Microsoft Copilot Studio is a graphical, low-code studio for building and managing AI-powered agents and workflows." — [Copilot Studio overview](https://learn.microsoft.com/en-us/microsoft-copilot-studio/fundamentals-what-is-copilot-studio) (2026-10-27) | "one-on-one" 없음 (6쪽 확인) |

### 98 · 정답 Code

- **문제**: 내 컴퓨터에서 돌 때 허용한 폴더와 주소만 쓰게 막는 '샌드박스'가 있는 것은?
- **화면에 나오는 해설** (맞혀도 · 틀려도 서버가 보내요): Code 는 말로 설명하면 앱·대시보드·스크립트를 만들어 주는 곳이에요. / 샌드박스는 내 컴퓨터에서 읽고 쓰고 접속할 수 있는 범위를 제한해요. / 승인을 해도 샌드박스가 허용한 범위를 넘지는 못해요.
- **정답이 되는 근거** (Code)
  - "When Copilot Code runs a project on your device, the Sandbox limits what it can read, change, and reach on the network to what you and your organization allow." — [Sandbox in Copilot Code (Frontier)](https://learn.microsoft.com/en-us/copilot/code/code-secure-local-execution) (2026-11-17)
- **다른 네 이름이 아닌 근거**

| 이름 | 근거 강도 | 이유 | 원문 인용 · 쪽 | 문서에 없음 (그 이름 문서 전체) |
| --- | --- | --- | --- | --- |
| Copilot | 지원 목록에 없음 | Copilot 문서에는 샌드박스가 나오지 않아요. | 정의: "It provides a secure, enterprise-ready AI chat that primarily uses web data and has limited use of organizational content." — [What is Microsoft Copilot?](https://learn.microsoft.com/en-us/copilot/plan/copilot-overview) (2026-11-30) | "sandbox" 없음 (1쪽 확인) |
| Cowork | 역할 정의가 다름 | Cowork 는 내 컴퓨터가 아니라 따로 격리된 환경에서 돌아요. 문서에 샌드박스는 나오지 않아요. | "Cowork runs in a secure, isolated environment." — [Copilot Cowork common questions](https://learn.microsoft.com/en-us/copilot/cowork/cowork-faq) (2026-11-16) | "sandbox" 없음 (12쪽 확인) |
| Autopilot | 직접 "아니다" | Autopilot 은 내 컴퓨터가 아니라 자기 클라우드 컴퓨터에서 일해요. 문서에 샌드박스는 나오지 않아요. | "Autopilot's cloud computer is separate from your local device" — [Autopilot (Frontier) requirements](https://learn.microsoft.com/en-us/copilot/autopilot/requirements) (2026-11-17) | "sandbox" 없음 (11쪽 확인) |
| Copilot Studio | 지원 목록에 없음 | Copilot Studio 문서에는 샌드박스가 나오지 않아요. | 정의: "Microsoft Copilot Studio is a graphical, low-code studio for building and managing AI-powered agents and workflows." — [Copilot Studio overview](https://learn.microsoft.com/en-us/microsoft-copilot-studio/fundamentals-what-is-copilot-studio) (2026-10-27) | "sandbox" 없음 (6쪽 확인) |

### 99 · 정답 Copilot

- **문제**: 한 번의 대화 안에서 몇 초~몇 분 만에 한 가지 일을 빠르게 도와주는 것은?
- **화면에 나오는 해설** (맞혀도 · 틀려도 서버가 보내요): Copilot 은 질문하면 바로 답과 초안을 주는 AI 채팅이에요. / 빠르고 한 가지에 집중하는 일(한 단계, 한 대화)을 몇 초~몇 분 안에 도와줘요. / 여러 단계가 이어진 큰 일은 Cowork 에 맡기는 쪽이에요.
- **정답이 되는 근거** (Copilot)
  - "Fast, focused, single task support" — [Copilot Cowork common questions](https://learn.microsoft.com/en-us/copilot/cowork/cowork-faq) (2026-11-16)
  - "Single step, single conversation" — [Copilot Cowork common questions](https://learn.microsoft.com/en-us/copilot/cowork/cowork-faq) (2026-11-16)
  - "Seconds to minutes" — [Copilot Cowork common questions](https://learn.microsoft.com/en-us/copilot/cowork/cowork-faq) (2026-11-16)
- **다른 네 이름이 아닌 근거**

| 이름 | 근거 강도 | 이유 | 원문 인용 · 쪽 | 문서에 없음 (그 이름 문서 전체) |
| --- | --- | --- | --- | --- |
| Code | 역할 정의가 다름 | Code 는 결과물을 만들고 미리 보며 다듬어 가는 도구예요. | "iterates with you until it works" — [Copilot Code overview (Frontier)](https://learn.microsoft.com/en-us/copilot/code/overview) (2026-11-12)<br>정의: "turns what you describe into working software" — [Copilot Code overview (Frontier)](https://learn.microsoft.com/en-us/copilot/code/overview) (2026-11-12) |  |
| Cowork | 역할 정의가 다름 | Cowork 는 몇 분~몇 시간 걸리는 여러 단계 작업을 처리해요. | "Minutes to hours (autonomous execution)" — [Copilot Cowork common questions](https://learn.microsoft.com/en-us/copilot/cowork/cowork-faq) (2026-11-16) |  |
| Autopilot | 직접 "아니다" | Autopilot 문서는 한 번의 질문은 채팅, 이어지는 후속 관리는 Autopilot 으로 나눠요. | "Use Copilot Chat for questions and conversational work. Use Autopilot when you want ongoing follow-through, recurring work, and continuity across conversations." — [Autopilot (Frontier) FAQ](https://learn.microsoft.com/en-us/copilot/autopilot/faq) (2026-11-17) |  |
| Copilot Studio | 역할 정의가 다름 | Copilot Studio 는 AI 도우미를 만들고 관리하는 도구예요. | 정의: "Microsoft Copilot Studio is a graphical, low-code studio for building and managing AI-powered agents and workflows." — [Copilot Studio overview](https://learn.microsoft.com/en-us/microsoft-copilot-studio/fundamentals-what-is-copilot-studio) (2026-10-27) |  |

### 100 · 정답 Cowork

- **문제**: 일하는 중 '이번 단계까지만 하고 멈춤'과 '즉시 멈춤'을 고를 수 있는 것은?
- **화면에 나오는 해설** (맞혀도 · 틀려도 서버가 보내요): Cowork 는 맡긴 일을 여러 단계로 나눠 대신 처리해 주는 곳이에요. / Pause(soft)는 지금 단계를 끝낸 뒤 멈추고, Pause(hard)는 바로 멈춰요. / 멈춘 뒤에는 다시 이어서 하거나 취소할 수 있어요.
- **정답이 되는 근거** (Cowork)
  - "Pause (soft) : Cowork finishes what it's currently doing, then pauses before starting the next step." — [Use Copilot Cowork](https://learn.microsoft.com/en-us/copilot/cowork/use-cowork) (2026-11-25)
  - "Pause (hard) : Cowork pauses immediately, including mid-step." — [Use Copilot Cowork](https://learn.microsoft.com/en-us/copilot/cowork/use-cowork) (2026-11-25)
- **다른 네 이름이 아닌 근거**

| 이름 | 근거 강도 | 이유 | 원문 인용 · 쪽 | 문서에 없음 (그 이름 문서 전체) |
| --- | --- | --- | --- | --- |
| Copilot | 지원 목록에 없음 | Copilot 는 한 번의 질문에 답하는 채팅이라 멈출 단계가 없어요. | 정의: "It provides a secure, enterprise-ready AI chat that primarily uses web data and has limited use of organizational content." — [What is Microsoft Copilot?](https://learn.microsoft.com/en-us/copilot/plan/copilot-overview) (2026-11-30) | "Pause (soft)" 없음 (1쪽 확인) |
| Code | 역할 정의가 다름 | Code 문서에는 두 가지 일시정지가 나오지 않아요(작업 방식은 Interactive·Plan·Automatic). | "Interactive (default): Step-by-step collaboration." — [Get started with Copilot Code (Frontier)](https://learn.microsoft.com/en-us/copilot/code/get-started) (2026-11-12) | "Pause (soft)" 없음 (9쪽 확인) |
| Autopilot | 역할 정의가 다름 | Autopilot 은 대화에서 멈춰 달라고 요청해요. 두 가지 일시정지 기능은 문서에 없어요. | "Open a conversation to clarify or change the task, or ask Autopilot to stop it." — [Autopilot (Frontier) FAQ](https://learn.microsoft.com/en-us/copilot/autopilot/faq) (2026-11-17) | "Pause (soft)" 없음 (11쪽 확인) |
| Copilot Studio | 지원 목록에 없음 | Copilot Studio 는 도우미를 만드는 도구이고, 이런 일시정지는 문서에 없어요. | 정의: "Microsoft Copilot Studio is a graphical, low-code studio for building and managing AI-powered agents and workflows." — [Copilot Studio overview](https://learn.microsoft.com/en-us/microsoft-copilot-studio/fundamentals-what-is-copilot-studio) (2026-10-27) | "Pause (soft)" 없음 (6쪽 확인) |

### 101 · 정답 Copilot Studio

- **문제**: 자동화 흐름을 혼자 돌리거나, AI 도우미의 도구로 붙여 결과를 돌려받게 하는 도구는?
- **화면에 나오는 해설** (맞혀도 · 틀려도 서버가 보내요): Copilot Studio 는 AI 도우미(에이전트)를 직접 만들어 게시하는 곳이에요. / 자동화 흐름(에이전트 플로우)은 혼자 돌려도 되고, 도우미에 도구로 붙여도 돼요. / 도구로 붙이면 흐름이 끝난 결과를 도우미에게 돌려줘요.
- **정답이 되는 근거** (Copilot Studio)
  - "Run them as standalone automations, or attach one to an agent as a tool that returns results to the agent." — [Copilot Studio overview](https://learn.microsoft.com/en-us/microsoft-copilot-studio/fundamentals-what-is-copilot-studio) (2026-10-27)
- **다른 네 이름이 아닌 근거**

| 이름 | 근거 강도 | 이유 | 원문 인용 · 쪽 | 문서에 없음 (그 이름 문서 전체) |
| --- | --- | --- | --- | --- |
| Copilot | 지원 목록에 없음 | Copilot 는 채팅이고, 자동화 흐름을 만들어 도구로 붙이는 기능은 문서에 없어요. | 정의: "It provides a secure, enterprise-ready AI chat that primarily uses web data and has limited use of organizational content." — [What is Microsoft Copilot?](https://learn.microsoft.com/en-us/copilot/plan/copilot-overview) (2026-11-30) | "agent flow" 없음 (1쪽 확인) |
| Code | 역할 정의가 다름 | Code 의 자동화는 내 컴퓨터에서 도는 저장된 작업이에요. 도우미에 도구로 붙이는 게 아니에요. | "An automation is a saved task that Code runs on your device, either on a schedule or whenever you start it." — [Automate work with Copilot Code (Frontier)](https://learn.microsoft.com/en-us/copilot/code/code-automations) (2026-11-03) | "agent flow" 없음 (9쪽 확인) |
| Cowork | 역할 정의가 다름 | Cowork 의 자동 작업은 예약 프롬프트와 이벤트 작업이에요. 도우미에 도구로 붙이는 흐름이 아니에요. | "Scheduled prompts run on a recurring schedule." — [Use Copilot Cowork](https://learn.microsoft.com/en-us/copilot/cowork/use-cowork) (2026-11-25) | "agent flow" 없음 (12쪽 확인) |
| Autopilot | 역할 정의가 다름 | Autopilot 의 자동화는 저장한 지시로 일정에 따라 도는 작업이에요. 도구로 붙이는 흐름이 아니에요. | "Work that runs on a schedule with saved instructions, identities, destinations, and permissions." — [Application card Autopilot (Frontier)](https://learn.microsoft.com/en-us/copilot/autopilot/microsoft-autopilot-application-card) (2026-11-17) | "agent flow" 없음 (11쪽 확인) |

### 102 · 정답 Copilot

- **문제**: Outlook 에서 쓰던 메일의 명확성·감정·말투를 코칭 팁으로 알려 주는 것은?
- **화면에 나오는 해설** (맞혀도 · 틀려도 서버가 보내요): Copilot 은 질문하면 바로 답과 초안을 주는 AI 채팅이에요. / Outlook 안에서 메일 초안과 스레드 요약, 말투 코칭 팁을 줘요. / 스레드는 같은 주제로 오간 메일 묶음이에요.
- **정답이 되는 근거** (Copilot)
  - "Outlook: Draft emails, summarize threads, and use the coaching tips to improve clarity, sentiment and tone" — [What is Microsoft Copilot?](https://learn.microsoft.com/en-us/copilot/plan/copilot-overview) (2026-11-30)
- **다른 네 이름이 아닌 근거**

| 이름 | 근거 강도 | 이유 | 원문 인용 · 쪽 | 문서에 없음 (그 이름 문서 전체) |
| --- | --- | --- | --- | --- |
| Code | 지원 목록에 없음 | Code 는 소프트웨어를 만드는 도구예요. 메일 코칭이 문서에 없어요. | 정의: "turns what you describe into working software" — [Copilot Code overview (Frontier)](https://learn.microsoft.com/en-us/copilot/code/overview) (2026-11-12) | "coaching" 없음 (9쪽 확인) |
| Cowork | 역할 정의가 다름 | Cowork 의 메일 기능은 쓰고 답하고 전달하고 보내는 일이에요. 말투 코칭은 문서에 없어요. | "Drafts, replies, forwards, and sends messages through Outlook." — [Copilot Cowork overview](https://learn.microsoft.com/en-us/copilot/cowork/) (2026-11-17) | "coaching" 없음 (12쪽 확인) |
| Autopilot | 지원 목록에 없음 | Autopilot 은 메일 초안을 쓰고 후속 연락을 챙겨요. 말투 코칭은 문서에 없어요. | 정의: "Autopilot is a constant, cloud-based agent in Microsoft Copilot." — [Autopilot (Frontier) overview](https://learn.microsoft.com/en-us/copilot/autopilot/overview) (2026-11-10) | "coaching" 없음 (11쪽 확인) |
| Copilot Studio | 지원 목록에 없음 | Copilot Studio 는 AI 도우미를 만드는 도구이고, 메일 코칭은 문서에 없어요. | 정의: "Microsoft Copilot Studio is a graphical, low-code studio for building and managing AI-powered agents and workflows." — [Copilot Studio overview](https://learn.microsoft.com/en-us/microsoft-copilot-studio/fundamentals-what-is-copilot-studio) (2026-10-27) | "coaching" 없음 (6쪽 확인) |

### 103 · 정답 Code

- **문제**: GitHub 에 연결해 브랜치·커밋·풀 리퀘스트(변경 제안) 초안까지 만드는 것은?
- **화면에 나오는 해설** (맞혀도 · 틀려도 서버가 보내요): Code 는 말로 설명하면 앱·대시보드·스크립트를 만들어 주는 곳이에요. / GitHub 에 연결하면 브랜치·커밋·풀 리퀘스트 초안을 만들어 줘요. / 브랜치는 원본과 따로 고쳐 보는 사본이고, 커밋은 그 고침의 저장 기록이에요.
- **정답이 되는 근거** (Code)
  - "Copilot Code can create branches, commits, and draft pull requests, and shows their status." — [Copilot Code overview (Frontier)](https://learn.microsoft.com/en-us/copilot/code/overview) (2026-11-12)
- **다른 네 이름이 아닌 근거**

| 이름 | 근거 강도 | 이유 | 원문 인용 · 쪽 | 문서에 없음 (그 이름 문서 전체) |
| --- | --- | --- | --- | --- |
| Copilot | 지원 목록에 없음 | Copilot 문서에는 브랜치·풀 리퀘스트를 만드는 기능이 나오지 않아요. | 정의: "It provides a secure, enterprise-ready AI chat that primarily uses web data and has limited use of organizational content." — [What is Microsoft Copilot?](https://learn.microsoft.com/en-us/copilot/plan/copilot-overview) (2026-11-30) | "pull request" 없음 (1쪽 확인) |
| Cowork | 역할 정의가 다름 | Cowork 는 Microsoft 365 업무를 대신 처리해요. 풀 리퀘스트는 문서에 없어요. | "Cowork carries out everyday tasks across your Microsoft 365 environment, such as sending emails, scheduling meetings, and creating documents. Copilot Code focuses on building software" — [Copilot Code common questions (Frontier)](https://learn.microsoft.com/en-us/copilot/code/code-faq) (2026-11-12) | "pull request" 없음 (12쪽 확인) |
| Autopilot | 직접 "아니다" | Autopilot 문서는 Code 의 소프트웨어 작업이 자동으로 Autopilot 기능은 아니라고 해요. | "Likewise, software tasks and parallel agents described for Code or GitHub Copilot aren't automatically Autopilot features." — [Autopilot (Frontier) FAQ](https://learn.microsoft.com/en-us/copilot/autopilot/faq) (2026-11-17) | "pull request" 없음 (11쪽 확인) |
| Copilot Studio | 지원 목록에 없음 | Copilot Studio 문서에는 브랜치·풀 리퀘스트를 만드는 기능이 나오지 않아요. | 정의: "Microsoft Copilot Studio is a graphical, low-code studio for building and managing AI-powered agents and workflows." — [Copilot Studio overview](https://learn.microsoft.com/en-us/microsoft-copilot-studio/fundamentals-what-is-copilot-studio) (2026-10-27) | "pull request" 없음 (6쪽 확인) |

### 104 · 정답 Autopilot

- **문제**: 한 사람에 하나만 만들고, 자기 이름·이메일 주소가 있어 내 일과 구분되는 것은?
- **화면에 나오는 해설** (맞혀도 · 틀려도 서버가 보내요): Autopilot 은 시키지 않아도 계속 챙겨 주는 나만의 AI 동료예요. / 사람마다 하나만 만들 수 있고, 자기 이름·모습·이메일 주소가 있어요. / 그래서 동료는 Teams·Outlook 에서 내 일과 Autopilot 의 일을 구분해요.
- **정답이 되는 근거** (Autopilot)
  - "Each person can have one Autopilot." — [Autopilot (Frontier) overview](https://learn.microsoft.com/en-us/copilot/autopilot/overview) (2026-11-10)
  - "Autopilot has its own name, avatar, and email address, and appears alongside you in Copilot, Teams, and Outlook so teammates can tell its work apart from yours." — [Application card Autopilot (Frontier)](https://learn.microsoft.com/en-us/copilot/autopilot/microsoft-autopilot-application-card) (2026-11-17)
- **다른 네 이름이 아닌 근거**

| 이름 | 근거 강도 | 이유 | 원문 인용 · 쪽 | 문서에 없음 (그 이름 문서 전체) |
| --- | --- | --- | --- | --- |
| Copilot | 지원 목록에 없음 | Copilot 는 내 계정으로 쓰는 채팅이에요. 자기 이름·이메일 주소는 문서에 없어요. | 정의: "It provides a secure, enterprise-ready AI chat that primarily uses web data and has limited use of organizational content." — [What is Microsoft Copilot?](https://learn.microsoft.com/en-us/copilot/plan/copilot-overview) (2026-11-30) | "avatar" 없음 (1쪽 확인) |
| Code | 역할 정의가 다름 | Code 는 내 Microsoft Entra 계정이나 개인 계정으로 로그인해서 써요. | "Identity : Sign in with your Microsoft Entra work account or a personal Microsoft account." — [Copilot Code (Frontier) requirements](https://learn.microsoft.com/en-us/copilot/code/code-requirements) (2026-11-16) | "avatar" 없음 (9쪽 확인) |
| Cowork | 역할 정의가 다름 | Cowork 가 하는 모든 행동은 내 Microsoft 365 계정으로 승인돼요. | "Every action Cowork takes is authorized through your Microsoft 365 account." — [Copilot Cowork common questions](https://learn.microsoft.com/en-us/copilot/cowork/cowork-faq) (2026-11-16) | "avatar" 없음 (12쪽 확인) |
| Copilot Studio | 역할 정의가 다름 | Copilot Studio 에서는 도우미를 여러 개 만들어요. 한 사람에 하나가 아니에요. | "Build agents and workflows, connect them to your organization's data and systems, and publish them to the channels where your users already work." — [Copilot Studio overview](https://learn.microsoft.com/en-us/microsoft-copilot-studio/fundamentals-what-is-copilot-studio) (2026-10-27) |  |

### 105 · 정답 Copilot Studio

- **문제**: AI 도우미를 고객이 쓰는 웹사이트나 모바일 앱에 올려(게시) 쓰게 하는 도구는?
- **화면에 나오는 해설** (맞혀도 · 틀려도 서버가 보내요): Copilot Studio 는 AI 도우미(에이전트)를 직접 만들어 게시하는 곳이에요. / 만든 도우미를 웹사이트·모바일 앱·Teams 같은 채널에 게시할 수 있어요. / 채널은 도우미와 사람이 대화하는 통로예요.
- **정답이 되는 근거** (Copilot Studio)
  - "By using Copilot Studio, you can publish agents that engage with your customers on multiple platforms or channels. For example, live websites, mobile apps, Microsoft Copilot, and messaging platforms like Teams and Facebook." — [Key concepts - Publish and deploy your agent](https://learn.microsoft.com/en-us/microsoft-copilot-studio/publication-fundamentals-publish-channels) (2026-09-16)
- **다른 네 이름이 아닌 근거**

| 이름 | 근거 강도 | 이유 | 원문 인용 · 쪽 | 문서에 없음 (그 이름 문서 전체) |
| --- | --- | --- | --- | --- |
| Copilot | 지원 목록에 없음 | Copilot 는 만들어진 AI 채팅을 쓰는 쪽이에요. 고객 채널에 도우미를 게시하는 기능은 문서에 없어요. | 정의: "It provides a secure, enterprise-ready AI chat that primarily uses web data and has limited use of organizational content." — [What is Microsoft Copilot?](https://learn.microsoft.com/en-us/copilot/plan/copilot-overview) (2026-11-30) | "live website" 없음 (1쪽 확인) |
| Code | 역할 정의가 다름 | Code 가 게시하는 것은 앱이고, 우리 조직 사람들이 열어서 써요. | "Build interactive apps and publish them to Copilot Managed Runtime that people in your organization can open and use." — [Copilot Code overview (Frontier)](https://learn.microsoft.com/en-us/copilot/code/overview) (2026-11-12) | "live website" 없음 (9쪽 확인) |
| Cowork | 역할 정의가 다름 | Cowork 가 게시하는 것은 앱이고, 이해관계자에게 공유해요. 고객 채널의 AI 도우미가 아니에요. | "You can refine the app in chat, open, publish, and share it with your stakeholders." — [Copilot Cowork overview](https://learn.microsoft.com/en-us/copilot/cowork/) (2026-11-17) | "live website" 없음 (12쪽 확인) |
| Autopilot | 역할 정의가 다름 | Autopilot 은 한 사람에 하나인 내 전용 에이전트라서 고객 채널에 게시하지 않아요. | "Each person can have one Autopilot." — [Autopilot (Frontier) overview](https://learn.microsoft.com/en-us/copilot/autopilot/overview) (2026-11-10) | "live website" 없음 (11쪽 확인) |

### 106 · 정답 Copilot

- **문제**: Teams 회의에서 말한 내용을 글로 옮겨 적고(전사) 할 일을 정리해 주는 것은?
- **화면에 나오는 해설** (맞혀도 · 틀려도 서버가 보내요): Copilot 은 질문하면 바로 답과 초안을 주는 AI 채팅이에요. / Teams 안에서 회의를 받아 적고(전사) 요약하고, 할 일을 정리해 줘요. / 받아 적기(전사)는 말한 내용을 글자로 옮기는 거예요.
- **정답이 되는 근거** (Copilot)
  - "Teams: Summarize (up to 30 days) and transcribe meetings, and capture action items" — [What is Microsoft Copilot?](https://learn.microsoft.com/en-us/copilot/plan/copilot-overview) (2026-11-30)
- **다른 네 이름이 아닌 근거**

| 이름 | 근거 강도 | 이유 | 원문 인용 · 쪽 | 문서에 없음 (그 이름 문서 전체) |
| --- | --- | --- | --- | --- |
| Code | 지원 목록에 없음 | Code 는 소프트웨어를 만드는 도구예요. 회의 전사는 문서에 없어요. | 정의: "turns what you describe into working software" — [Copilot Code overview (Frontier)](https://learn.microsoft.com/en-us/copilot/code/overview) (2026-11-12) | "transcribe meetings" 없음 (9쪽 확인) |
| Cowork | 역할 정의가 다름 | Cowork 의 회의 기능은 다가오는 회의를 준비하도록 돕는 거예요. 회의 전사는 문서에 없어요. | "Get meeting intelligence and insights to help you prepare for upcoming sessions." — [Copilot Cowork overview](https://learn.microsoft.com/en-us/copilot/cowork/) (2026-11-17) | "transcribe meetings" 없음 (12쪽 확인) |
| Autopilot | 역할 정의가 다름 | Autopilot 은 회의 브리핑을 준비하고 일정을 잡아 줘요. 회의 전사는 문서에 없어요. | "You can ask Autopilot to prepare a meeting brief, find meeting times, draft an invitation, review upcoming deliverables, or create calendar time for a task." — [Autopilot (Frontier) FAQ](https://learn.microsoft.com/en-us/copilot/autopilot/faq) (2026-11-17) | "transcribe meetings" 없음 (11쪽 확인) |
| Copilot Studio | 지원 목록에 없음 | Copilot Studio 는 AI 도우미를 만드는 도구이고, 회의 전사는 문서에 없어요. | 정의: "Microsoft Copilot Studio is a graphical, low-code studio for building and managing AI-powered agents and workflows." — [Copilot Studio overview](https://learn.microsoft.com/en-us/microsoft-copilot-studio/fundamentals-what-is-copilot-studio) (2026-10-27) | "transcribe meetings" 없음 (6쪽 확인) |

### 107 · 정답 Code

- **문제**: 작업 방식을 '함께 진행·먼저 계획·자동 진행' 중에서 고르는 것은?
- **화면에 나오는 해설** (맞혀도 · 틀려도 서버가 보내요): Code 는 말로 설명하면 앱·대시보드·스크립트를 만들어 주는 곳이에요. / 작업 방식(Interactive·Plan·Automatic)을 고를 수 있어요. / 함께 진행은 대화하며 단계별로, 계획은 먼저 계획을 세운 뒤 실행해요.
- **정답이 되는 근거** (Code)
  - "Interactive (default): Step-by-step collaboration." — [Get started with Copilot Code (Frontier)](https://learn.microsoft.com/en-us/copilot/code/get-started) (2026-11-12)
  - "Plan : Plan first, then execute." — [Get started with Copilot Code (Frontier)](https://learn.microsoft.com/en-us/copilot/code/get-started) (2026-11-12)
  - "Automatic : (Only available when Always allow is enabled.) Run end-to-end with fewer interruptions." — [Get started with Copilot Code (Frontier)](https://learn.microsoft.com/en-us/copilot/code/get-started) (2026-11-12)
- **다른 네 이름이 아닌 근거**

| 이름 | 근거 강도 | 이유 | 원문 인용 · 쪽 | 문서에 없음 (그 이름 문서 전체) |
| --- | --- | --- | --- | --- |
| Copilot | 지원 목록에 없음 | Copilot 문서에는 작업 방식을 고르는 기능이 나오지 않아요. | 정의: "It provides a secure, enterprise-ready AI chat that primarily uses web data and has limited use of organizational content." — [What is Microsoft Copilot?](https://learn.microsoft.com/en-us/copilot/plan/copilot-overview) (2026-11-30) | "working mode" 없음 (1쪽 확인) |
| Cowork | 역할 정의가 다름 | Cowork 는 모델과 추론 강도를 골라요. 작업 방식(함께 진행·계획·자동)을 고르는 기능은 문서에 없어요. | "Reasoning effort levels give you more control over how Cowork balances quality, speed, and cost." — [Choose a model for Copilot Cowork](https://learn.microsoft.com/en-us/copilot/cowork/cowork-models) (2026-11-06) | "working mode" 없음 (12쪽 확인) |
| Autopilot | 역할 정의가 다름 | Autopilot 은 요청을 계획해 스스로 진행해요. 작업 방식을 고르는 기능은 문서에 없어요. | "Autopilot can break a natural-language request into steps and use the capabilities available for the task." — [Application card Autopilot (Frontier)](https://learn.microsoft.com/en-us/copilot/autopilot/microsoft-autopilot-application-card) (2026-11-17) | "working mode" 없음 (11쪽 확인) |
| Copilot Studio | 지원 목록에 없음 | Copilot Studio 는 AI 도우미를 만드는 도구이고, 작업 방식 선택은 문서에 없어요. | 정의: "Microsoft Copilot Studio is a graphical, low-code studio for building and managing AI-powered agents and workflows." — [Copilot Studio overview](https://learn.microsoft.com/en-us/microsoft-copilot-studio/fundamentals-what-is-copilot-studio) (2026-10-27) | "working mode" 없음 (6쪽 확인) |

### 108 · 정답 Autopilot

- **문제**: 만들 때 내 최근 업무에서 알아낸 사람·맡은 일·반복 약속을 먼저 보여 주는 것은?
- **화면에 나오는 해설** (맞혀도 · 틀려도 서버가 보내요): Autopilot 은 시키지 않아도 계속 챙겨 주는 나만의 AI 동료예요. / 만든 뒤 최근 업무에서 추정한 사람·책임·반복 약속을 보여 줘요. / 내가 '좋아요(Looks good)'로 받아들이거나 고친 다음에 믿고 써요.
- **정답이 되는 근거** (Autopilot)
  - "review the people, responsibilities, and recurring commitments Autopilot inferred from your recent work." — [Get started with Autopilot (Frontier)](https://learn.microsoft.com/en-us/copilot/autopilot/get-started) (2026-11-10)
  - "Select Looks good to accept it, or revise or reset anything that's inaccurate before you rely on it." — [Get started with Autopilot (Frontier)](https://learn.microsoft.com/en-us/copilot/autopilot/get-started) (2026-11-10)
- **다른 네 이름이 아닌 근거**

| 이름 | 근거 강도 | 이유 | 원문 인용 · 쪽 | 문서에 없음 (그 이름 문서 전체) |
| --- | --- | --- | --- | --- |
| Copilot | 지원 목록에 없음 | Copilot 는 내 업무를 미리 추정해 보여 주지 않고, 물어보면 답하는 채팅이에요. | 정의: "It provides a secure, enterprise-ready AI chat that primarily uses web data and has limited use of organizational content." — [What is Microsoft Copilot?](https://learn.microsoft.com/en-us/copilot/plan/copilot-overview) (2026-11-30) | "inferred from your recent work" 없음 (1쪽 확인) |
| Code | 역할 정의가 다름 | Code 는 만들 때 무엇을 만들지 질문하는 도구예요. 업무에서 알아낸 사람·약속을 보여 주지 않아요. | "Clarifying questions : Copilot Code might ask a few questions before it builds, such as what kind of app you want and how it should look." — [Get started with Copilot Code (Frontier)](https://learn.microsoft.com/en-us/copilot/code/get-started) (2026-11-12) | "inferred from your recent work" 없음 (9쪽 확인) |
| Cowork | 역할 정의가 다름 | Cowork 는 요청이 오면 그때 일해요. 처음에 내 업무를 추정해 보여 주는 단계는 문서에 없어요. | "Type what you want done in the chat input" — [Get started with Copilot Cowork](https://learn.microsoft.com/en-us/copilot/cowork/get-started) (2026-09-14) | "inferred from your recent work" 없음 (12쪽 확인) |
| Copilot Studio | 지원 목록에 없음 | Copilot Studio 는 도우미를 만드는 도구이고, 내 업무를 추정해 보여 주는 단계는 문서에 없어요. | 정의: "Microsoft Copilot Studio is a graphical, low-code studio for building and managing AI-powered agents and workflows." — [Copilot Studio overview](https://learn.microsoft.com/en-us/microsoft-copilot-studio/fundamentals-what-is-copilot-studio) (2026-10-27) | "inferred from your recent work" 없음 (6쪽 확인) |

### 109 · 정답 Cowork

- **문제**: 메일이 오거나 Teams 에서 내가 언급되면 시작하되, 초안만 만들고 승인을 받는 것은?
- **화면에 나오는 해설** (맞혀도 · 틀려도 서버가 보내요): Cowork 는 맡긴 일을 여러 단계로 나눠 대신 처리해 주는 곳이에요. / 메일이 오거나 Teams 에서 내가 @멘션되면 시작하는 이벤트 작업이 있어요. / 기본은 '초안만 준비하고, 내가 승인한 뒤 실행'이에요.
- **정답이 되는 근거** (Cowork)
  - "Event-driven tasks run when something happens — when you receive a matching email, or when a Teams message arrives (including when you're @mentioned)." — [Use Copilot Cowork](https://learn.microsoft.com/en-us/copilot/cowork/use-cowork) (2026-11-25)
  - "Event-driven tasks default to draft-and-approve." — [Use Copilot Cowork](https://learn.microsoft.com/en-us/copilot/cowork/use-cowork) (2026-11-25)
- **다른 네 이름이 아닌 근거**

| 이름 | 근거 강도 | 이유 | 원문 인용 · 쪽 | 문서에 없음 (그 이름 문서 전체) |
| --- | --- | --- | --- | --- |
| Copilot | 지원 목록에 없음 | Copilot 는 내가 물어야 답하는 채팅이라 이벤트로 시작하는 작업이 문서에 없어요. | 정의: "It provides a secure, enterprise-ready AI chat that primarily uses web data and has limited use of organizational content." — [What is Microsoft Copilot?](https://learn.microsoft.com/en-us/copilot/plan/copilot-overview) (2026-11-30) | "draft-and-approve" 없음 (1쪽 확인) |
| Code | 역할 정의가 다름 | Code 의 자동화는 예약이나 내가 시작할 때 내 컴퓨터에서 돌아요. | "An automation is a saved task that Code runs on your device, either on a schedule or whenever you start it." — [Automate work with Copilot Code (Frontier)](https://learn.microsoft.com/en-us/copilot/code/code-automations) (2026-11-03) | "draft-and-approve" 없음 (9쪽 확인) |
| Autopilot | 직접 "아니다" | Autopilot 은 요청과 맞는 행동은 승인 없이 실행해요. 기본이 초안·승인이 아니에요. | "The automatic review system decides. If the action matches your request, it runs without an approval request." — [How Autopilot reviews actions](https://learn.microsoft.com/en-us/copilot/autopilot/approval) (2026-11-10) | "draft-and-approve" 없음 (11쪽 확인) |
| Copilot Studio | 지원 목록에 없음 | Copilot Studio 는 도우미를 만드는 도구이고, 이 기본값은 문서에 없어요. | 정의: "Microsoft Copilot Studio is a graphical, low-code studio for building and managing AI-powered agents and workflows." — [Copilot Studio overview](https://learn.microsoft.com/en-us/microsoft-copilot-studio/fundamentals-what-is-copilot-studio) (2026-10-27) | "draft-and-approve" 없음 (6쪽 확인) |

### 110 · 정답 Copilot

- **문제**: Edge 오른쪽 위 아이콘으로 열어, 보고 있는 웹사이트를 요약해 주는 것은?
- **화면에 나오는 해설** (맞혀도 · 틀려도 서버가 보내요): Copilot 은 질문하면 바로 답과 초안을 주는 AI 채팅이에요. / Edge 브라우저 오른쪽 위의 아이콘으로 열면, 보고 있는 웹사이트를 요약해 줘요. / 일부 문서도 요약해 줘요.
- **정답이 되는 근거** (Copilot)
  - "Copilot Chat in Edge (select the Copilot icon in the upper-right corner of the Edge browser). Use Copilot Chat to summarize website content and some document types displayed in Edge." — [What is Microsoft Copilot?](https://learn.microsoft.com/en-us/copilot/plan/copilot-overview) (2026-11-30)
- **다른 네 이름이 아닌 근거**

| 이름 | 근거 강도 | 이유 | 원문 인용 · 쪽 | 문서에 없음 (그 이름 문서 전체) |
| --- | --- | --- | --- | --- |
| Code | 지원 목록에 없음 | Code 는 소프트웨어를 만드는 도구예요. Edge 에서 웹사이트를 요약하는 기능은 문서에 없어요. | 정의: "turns what you describe into working software" — [Copilot Code overview (Frontier)](https://learn.microsoft.com/en-us/copilot/code/overview) (2026-11-12) | "summarize website" 없음 (9쪽 확인) |
| Cowork | 역할 정의가 다름 | Cowork 는 일을 하려고 Edge 에 보이지 않는 별도 탭을 열어 일해요. 보고 있는 페이지를 요약하는 기능이 아니에요. | "When Cowork needs to use a website to complete a task, it opens a hidden tab in Microsoft Edge and works there." — [Use the local browser with Copilot Cowork](https://learn.microsoft.com/en-us/copilot/cowork/cowork-local-browser) (2026-10-22) | "summarize website" 없음 (12쪽 확인) |
| Autopilot | 역할 정의가 다름 | Autopilot 은 그 대화에서 쓰는 탭에서만 일해요. 보고 있는 페이지를 요약하는 기능이 아니에요. | "Autopilot works only in the tabs it uses for that conversation" — [Autopilot (Frontier) FAQ](https://learn.microsoft.com/en-us/copilot/autopilot/faq) (2026-11-17) | "summarize website" 없음 (11쪽 확인) |
| Copilot Studio | 지원 목록에 없음 | Copilot Studio 는 AI 도우미를 만드는 웹 도구예요. Edge 요약은 문서에 없어요. | 정의: "Microsoft Copilot Studio is a graphical, low-code studio for building and managing AI-powered agents and workflows." — [Copilot Studio overview](https://learn.microsoft.com/en-us/microsoft-copilot-studio/fundamentals-what-is-copilot-studio) (2026-10-27) | "summarize website" 없음 (6쪽 확인) |

### 111 · 정답 Copilot Studio

- **문제**: AI 도우미가 일하는 엔진을 업무용·고객 응대용·규칙 기반 중에서 고르는 도구는?
- **화면에 나오는 해설** (맞혀도 · 틀려도 서버가 보내요): Copilot Studio 는 AI 도우미(에이전트)를 직접 만들어 게시하는 곳이에요. / 엔진(하니스)에 따라 도우미가 생각하는 방식과 할 수 있는 일이 달라져요. / 규칙 기반은 정해 둔 주제와 순서대로 답하는 방식이에요.
- **정답이 되는 근거** (Copilot Studio)
  - "The Microsoft Copilot harness for reasoning-heavy, multi-step work and complex business processes." — [Copilot Studio overview](https://learn.microsoft.com/en-us/microsoft-copilot-studio/fundamentals-what-is-copilot-studio) (2026-10-27)
  - "The Customer Conversation harness for agents that answer questions and resolve issues for customers over voice and chat." — [Copilot Studio overview](https://learn.microsoft.com/en-us/microsoft-copilot-studio/fundamentals-what-is-copilot-studio) (2026-10-27)
  - "The standard harness for rule-based agents and structured, repeatable conversations." — [Copilot Studio overview](https://learn.microsoft.com/en-us/microsoft-copilot-studio/fundamentals-what-is-copilot-studio) (2026-10-27)
- **다른 네 이름이 아닌 근거**

| 이름 | 근거 강도 | 이유 | 원문 인용 · 쪽 | 문서에 없음 (그 이름 문서 전체) |
| --- | --- | --- | --- | --- |
| Copilot | 지원 목록에 없음 | Copilot 문서에는 일하는 엔진(하니스)을 고르는 기능이 나오지 않아요. | 정의: "It provides a secure, enterprise-ready AI chat that primarily uses web data and has limited use of organizational content." — [What is Microsoft Copilot?](https://learn.microsoft.com/en-us/copilot/plan/copilot-overview) (2026-11-30) | "harness" 없음 (1쪽 확인) |
| Code | 역할 정의가 다름 | Code 에서는 모델을 고르거나 Auto 로 맡겨요. 엔진(하니스) 선택은 문서에 없어요. | "Select the model picker in the composer to choose the model Copilot Code uses" — [Get started with Copilot Code (Frontier)](https://learn.microsoft.com/en-us/copilot/code/get-started) (2026-11-12) | "harness" 없음 (9쪽 확인) |
| Cowork | 역할 정의가 다름 | Cowork 에서는 모델과 추론 강도를 골라요. 엔진(하니스) 선택은 문서에 없어요. | "Reasoning effort levels give you more control over how Cowork balances quality, speed, and cost." — [Choose a model for Copilot Cowork](https://learn.microsoft.com/en-us/copilot/cowork/cowork-models) (2026-11-06) | "harness" 없음 (12쪽 확인) |
| Autopilot | 역할 정의가 다름 | Autopilot 은 모델을 고르는 기능도 따로 없어요. | "Users can't switch models through a prompt, and there's no separate model selection control for Autopilot." — [Application card Autopilot (Frontier)](https://learn.microsoft.com/en-us/copilot/autopilot/microsoft-autopilot-application-card) (2026-11-17) | "harness" 없음 (11쪽 확인) |

### 112 · 정답 Code

- **문제**: 정해 둔 프로젝트 폴더 밖이나 터미널 명령(컴퓨터에 글자로 내리는 명령)을 쓰기 전에 승인을 묻는 것은?
- **화면에 나오는 해설** (맞혀도 · 틀려도 서버가 보내요): Code 는 말로 설명하면 앱·대시보드·스크립트를 만들어 주는 곳이에요. / 프로젝트 폴더 밖 접근, 인터넷 연결, 터미널 명령 앞에서 승인을 물어요. / 터미널 명령은 컴퓨터에 글자로 직접 내리는 명령이에요.
- **정답이 되는 근거** (Code)
  - "Copilot Code asks for your approval before it reaches outside that folder, makes a network connection, or runs a terminal command." — [Copilot Code overview (Frontier)](https://learn.microsoft.com/en-us/copilot/code/overview) (2026-11-12)
- **다른 네 이름이 아닌 근거**

| 이름 | 근거 강도 | 이유 | 원문 인용 · 쪽 | 문서에 없음 (그 이름 문서 전체) |
| --- | --- | --- | --- | --- |
| Copilot | 지원 목록에 없음 | Copilot 는 질문에 답하는 채팅이라 폴더 밖 접근·터미널 명령을 하지 않아요. | 정의: "It provides a secure, enterprise-ready AI chat that primarily uses web data and has limited use of organizational content." — [What is Microsoft Copilot?](https://learn.microsoft.com/en-us/copilot/plan/copilot-overview) (2026-11-30) | "terminal" 없음 (1쪽 확인) |
| Cowork | 역할 정의가 다름 | Cowork 가 승인을 묻는 것은 메일 보내기·Teams 글 올리기 같은 민감한 행동이에요. | "Before Cowork takes a sensitive action like sending an email or posting in Teams, it displays an approval prompt." — [Copilot Cowork common questions](https://learn.microsoft.com/en-us/copilot/cowork/cowork-faq) (2026-11-16) | "terminal command" 없음 (12쪽 확인) |
| Autopilot | 역할 정의가 다름 | Autopilot 은 보내기·공유·삭제·변경 같은 행동에 대해 자동 검토 후 승인을 물어요. 터미널 명령은 문서에 없어요. | "Sending, sharing, deleting, or changing mail, calendars, files, chats, or content in other apps" — [How Autopilot reviews actions](https://learn.microsoft.com/en-us/copilot/autopilot/approval) (2026-11-10) | "terminal command" 없음 (11쪽 확인) |
| Copilot Studio | 지원 목록에 없음 | Copilot Studio 는 AI 도우미를 만드는 웹 도구이고, 터미널 명령 승인은 문서에 없어요. | 정의: "Microsoft Copilot Studio is a graphical, low-code studio for building and managing AI-powered agents and workflows." — [Copilot Studio overview](https://learn.microsoft.com/en-us/microsoft-copilot-studio/fundamentals-what-is-copilot-studio) (2026-10-27) | "terminal command" 없음 (6쪽 확인) |

### 113 · 정답 Autopilot

- **문제**: 내 Microsoft 365 프로필의 '비서(Assistant)' 칸에 지정할 수 있는 AI는?
- **화면에 나오는 해설** (맞혀도 · 틀려도 서버가 보내요): Autopilot 은 시키지 않아도 계속 챙겨 주는 나만의 AI 동료예요. / 내 Microsoft 365 프로필의 연락처 '비서(Assistant)' 칸에 Autopilot 을 지정할 수 있어요. / 지정만으로 권한이 생기지는 않아요.
- **정답이 되는 근거** (Autopilot)
  - "Open Contact , in the Assistant field, select your Autopilot." — [Autopilot (Frontier) FAQ](https://learn.microsoft.com/en-us/copilot/autopilot/faq) (2026-11-17)
  - "Setting your profile's Assistant doesn't by itself grant Autopilot permissions or enable collaboration." — [Autopilot (Frontier) FAQ](https://learn.microsoft.com/en-us/copilot/autopilot/faq) (2026-11-17)
- **다른 네 이름이 아닌 근거**

| 이름 | 근거 강도 | 이유 | 원문 인용 · 쪽 | 문서에 없음 (그 이름 문서 전체) |
| --- | --- | --- | --- | --- |
| Copilot | 지원 목록에 없음 | Copilot 문서에는 프로필의 비서 칸에 지정하는 기능이 나오지 않아요. | 정의: "It provides a secure, enterprise-ready AI chat that primarily uses web data and has limited use of organizational content." — [What is Microsoft Copilot?](https://learn.microsoft.com/en-us/copilot/plan/copilot-overview) (2026-11-30) | "Assistant field" 없음 (1쪽 확인) |
| Code | 지원 목록에 없음 | Code 문서에는 프로필의 비서 칸에 지정하는 기능이 나오지 않아요. | 정의: "turns what you describe into working software" — [Copilot Code overview (Frontier)](https://learn.microsoft.com/en-us/copilot/code/overview) (2026-11-12) | "Assistant field" 없음 (9쪽 확인) |
| Cowork | 지원 목록에 없음 | Cowork 문서에는 프로필의 비서 칸에 지정하는 기능이 나오지 않아요. | 정의: "Microsoft Copilot Cowork can carry out tasks on your behalf." — [Copilot Cowork overview](https://learn.microsoft.com/en-us/copilot/cowork/) (2026-11-17) | "Assistant field" 없음 (12쪽 확인) |
| Copilot Studio | 지원 목록에 없음 | Copilot Studio 문서에는 프로필의 비서 칸에 지정하는 기능이 나오지 않아요. | 정의: "Microsoft Copilot Studio is a graphical, low-code studio for building and managing AI-powered agents and workflows." — [Copilot Studio overview](https://learn.microsoft.com/en-us/microsoft-copilot-studio/fundamentals-what-is-copilot-studio) (2026-10-27) | "Assistant field" 없음 (6쪽 확인) |

## 뺀 문제와 이유

| 후보 | 뺀 이유 |
| --- | --- |
| 샌드박스에서 돌고 클라우드에서도 도는 복잡한 일 도우미 (처음 받은 예시) | Code(내 컴퓨터의 샌드박스 · 클라우드의 격리된 환경), Cowork(격리된 환경에서 실행), Autopilot(격리된 실행 환경 · 클라우드 컴퓨터)이 모두 해당해서 정답이 하나로 안 가려져요. 그래서 "내 컴퓨터에서 돌 때 폴더·주소를 제한하는 샌드박스"처럼 Code 에만 있는 사실로 좁혀서 물어요. |
| 노트북을 꺼도 클라우드에서 계속 일함 | Autopilot 문서에만 적혀 있지만, Cowork 예약 프롬프트가 클라우드에서 도는지는 문서에 없어서 "다른 이름은 아니다"를 확인할 수 없어요. |
| 기억(메모리)을 쌓아 일을 이어 감 | Autopilot 은 대화·개인·작업 공간 기억이 있지만 Cowork 와 Code 도 "대화 범위 기억"이 문서에 있고 "Cowork memory"도 나와서 구분이 흐려요. |
| 클라우드 컴퓨터라서 내 컴퓨터의 폴더·앱에 못 닿음 | Autopilot 뿐 아니라 Cowork 도 "내 컴퓨터의 파일은 열거나 고칠 수 없다"고 문서에 적혀 있어요. |
| "@이름"으로 동료처럼 불러서 일을 시킴 | 공식 블로그는 Autopilot 을 @멘션한다고 하지만, Learn 문서에는 Copilot Studio 에이전트도 자기 계정으로 동료처럼 일할 수 있다고 나와요(미리 보기). 둘이 해당해요. |
| 내 권한으로 일하기도, 자기 신원으로 일하기도 함 | Autopilot 문서에 나오지만 Copilot Studio 도 "에이전트 사용자 인증"과 "에이전트 계정"을 문서에서 설명해서 한 이름으로 안 가려져요. |
| 정해진 시각이나 어떤 일이 생기면 반복 실행 | Cowork(예약 프롬프트·이벤트 작업), Autopilot(루틴), Code(내 컴퓨터 자동화), Copilot Studio(트리거) 모두 해요. |
| 각 단계가 화면에 보임 · 도중에 끼어들어 방향을 바꿈 | Cowork · Code · Autopilot 문서에 모두 나와요. |
| 말로 설명해서 앱을 만들고 공유 | Code, Cowork 의 앱 만들기, Copilot Studio 앱(미리 보기)이 모두 해당해요. |
| Code 의 실시간 미리보기 · 코드 보기 · 이전 버전으로 되돌리기 | Cowork 의 앱 만들기에도 변경 내용을 바로 미리 보는 화면이 있고, Cowork 가 고친 파일에는 버전 기록이 남아서 Code 에만 있는 사실이라고 하기 어려워요. |
| Code 가 GitHub Copilot 과 같은 기술로 만들어짐 (공식 블로그) | Copilot Studio 에도 "GitHub Copilot 하니스"(엔진)가 있어서 구분이 흐려요. |
| 사용자 정의 스킬(SKILL.md) | Cowork 와 Autopilot 둘 다 SKILL.md 스킬을 만들어요. |
| 플러그인으로 기능 확장 | Cowork · Code · Autopilot 모두 플러그인을 써요. |
| Edge 브라우저에서 내 로그인 상태로 웹 작업을 대신함 | Cowork 와 Autopilot 둘 다 해요. |
| Adaptive Card(버튼 있는 카드 응답) | Cowork 와 Copilot Studio 둘 다 문서에 나와요. |
| 모델·추론 강도(생각하는 정도)를 고름 | Cowork 문서에만 "추론 강도"가 나오지만, 문서 밖의 Copilot 채팅에도 비슷한 설정이 있을 수 있어 "다른 이름은 아니다"를 확인할 수 없어요. |
| Copilot 의 웹 자료 위주 · 회사 자료는 직접 올려야 함 | Basic 라이선스 설명이고 Premium 은 회사 자료를 바로 써서 "상황에 따라 다름"이에요. |
| Copilot 이 Outlook·Teams 에서 열어 둔 내용을 바로 앎 | Cowork 도 Outlook·Teams 안에서 쓸 수 있다고 문서에 나와서 확정하기 어려워요. |
| Copilot Studio 의 지식 소스 연결 | Copilot · Cowork 도 회사 자료를 근거로 답해서 일반인에게는 구분이 흐려요. |
| Copilot Studio 게시 전 데모 웹사이트 · Code 모바일(클라우드 세션만) | Studio/Code 에만 있는 사실이지만 이름의 개념이 아니라 화면 세부 기능이에요. |
| Autopilot 의 루틴 | 이름만 다르고 Cowork 예약 프롬프트 · Code 자동화와 같은 일이에요. |
| 사용량(크레딧) 과금·정책 | Cowork · Code · Autopilot · Copilot Studio 가 모두 사용량 과금이라 구분이 안 돼요. 가격은 바뀔 수도 있어요. |
| 예약 작업이 내 컴퓨터에서 돌아서 컴퓨터·앱이 켜져 있어야 함 (Code) | Code 문서는 분명하지만(클라우드 자동화는 없음), Cowork 예약 프롬프트가 어디서 도는지는 문서에 없어서 "다른 이름은 아니다"를 확인할 수 없어요. |
| 새 요청에 지난 채팅 대화와 지난 작업을 골라 참고 자료로 넣음 (Cowork) | Autopilot 문서에도 "이전 작업을 알려 주면 이어서 한다"는 말이 있어서, 골라 넣는 방식과 말로 알려 주는 방식의 차이가 일반인에게는 구분되지 않아요. |
