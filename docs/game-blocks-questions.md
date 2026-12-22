# 블록 러너 퀴즈 문제 은행 (챌린지 15)

> 이 표는 `tools/game/questions/ch-copilot-quiz-blocks.json` 에서 `node tools/game/build-blocks-questions.mjs` 가 만들어요. 직접 고치지 마세요.
> 근거는 2026-12-02 에 Microsoft Learn 쪽을 직접 열어 확인했어요. 쪽에 적힌 영어 원문은 원본 파일에 있고, `node tools/game/verify-blocks-sources.mjs` 가 인터넷에서 다시 대조해요(정답 근거 + 다른 세 이름이 아닌 근거 + 뺀 소재의 원문).
> 정답·해설은 서버 키(`api/src/game-keys/ch-copilot-quiz-blocks.json`)에만 있고 사이트에는 나가지 않아요. 이 문서는 저장소 안에서만 봐요.

- 문제 18개 중 도전마다 서버가 10개를 무작위로 뽑아요. 문제 번호는 61~78 이에요(옛 은행 1~30 은 이미 공개돼 있어서, 옛 도전·옛 화면이 새 정답으로 판정되지 않게 새 번호를 써요).
- 모든 문제의 보기는 늘 **Copilot · Cowork · Code · Autopilot** 네 가지예요. 블록 네 개에 이 이름이 적히고 자리만 도전마다·문제마다 섞여요. 오답 3개는 항상 나머지 세 이름이에요.
- 정답 수: Copilot 4 · Cowork 4 · Code 5 · Autopilot 5. Cowork 는 문서가 다른 이름과 가르는 개념이 적어서 4개예요(억지로 늘리지 않았어요).
- 문제는 "이런 상황에 무엇을 쓰나요?"가 아니라 **이름을 가르는 개념**(어디서 돌아가나 · 어떻게 승인받나 · 누구의 신원인가 · 무엇을 만드나)을 물어요. 다른 이름도 할 수 있는 일은 문제로 쓰지 않았어요(아래 "뺀 문제와 이유").
- Code · Autopilot 은 2026년 12월 기준 Frontier(미리 보기)예요. 이름과 기능이 바뀔 수 있어서 시작 화면에 적었어요.

## 모호성 검사 (문제마다 했어요)

1. 문제의 문장이 네 이름 각각에 대해 참인지 Microsoft Learn 쪽으로 확인해요.
2. **정답 하나에서만 참**이고 다른 세 이름은 아니라는 근거가 있을 때만 써요. 다른 이름도 할 수 있거나 "상황에 따라 다르다"면 뺐어요.
3. 문제 글에는 네 이름(정답 포함)이 나오지 않아요.
4. 아래 표의 **근거 강도**는 다른 세 이름이 왜 아닌지에 대한 증거의 세기예요.

| 강도 | 뜻 | 개수 |
| --- | --- | --- |
| 직접 | 문서가 그 이름에 대해 "그렇지 않다 / 못한다 / 다르다"고 직접 적었어요 | 18 |
| 정의 | 문서가 그 이름의 역할을 다르게 정의해요(그 일이 그 이름의 일이 아니에요) | 26 |
| 목록 | 문서가 그 이름을 쓰는 곳·기능을 목록으로 적었는데 거기에 없어요(문서에 없다는 근거라서 실제 제품에서 생길 수 있어요) | 10 |

## 네 가지 이름의 뜻 (시작 화면 · 해설 3번째 줄)

| 이름 | 한 줄 뜻 | 문서가 말하는 것 | 원문 · 쪽 |
| --- | --- | --- | --- |
| Copilot | 질문에 답하고 글·초안을 써 주는 AI 채팅이에요. | Copilot Chat 은 초안·요약·질문 답을 주는 늘 켜진 AI 로 정의돼요. | “Always-on AI for drafting, summarizing, answering questions” <https://learn.microsoft.com/en-us/copilot/cowork/cowork-faq> |
| Cowork | 여러 단계의 일을 내 대신 해 주는 AI예요. | Cowork 는 Microsoft 365 전반의 여러 단계 일을 끝까지 하는 에이전트형 AI 로 정의돼요. | “Agentic AI that completes multistep work across Microsoft 365” <https://learn.microsoft.com/en-us/copilot/cowork/cowork-faq> |
| Code | 말로 설명한 프로그램을 만들어 주는 AI예요. | Code 는 설명한 것을 동작하는 소프트웨어로 만들어 줘요. | “The Code tab in Microsoft Copilot turns what you describe into working software.” <https://learn.microsoft.com/en-us/copilot/code/overview> |
| Autopilot | 시키지 않아도 계속 챙겨 주는 나만의 AI 동료예요. | Autopilot 은 사람마다 하나, 단계마다 시키지 않아도 일을 이어 가며 지속적인 후속 조치(follow-through)를 맡아요. | “Autopilot can keep working in the background without you prompting each individual step.” <https://learn.microsoft.com/en-us/copilot/autopilot/faq> |

## 문제 한눈에

| # | 문제 | 정답 | 아닌 이름과 근거 강도 |
| --- | --- | --- | --- |
| 61 | 한 대화 안에서 답과 글만 만들고, 대신 행동은 하지 않는 것은? | **Copilot** | Cowork 직접 · Code 정의 · Autopilot 직접 |
| 62 | 메일을 보내기 전에 미리보기를 보여 주고, 내가 승인해야 보내는 것은? | **Cowork** | Copilot 직접 · Code 정의 · Autopilot 직접 |
| 63 | 내 PC에서 고른 프로젝트 폴더 안의 파일을 읽고 쓰며 일하는 것은? | **Code** | Copilot 정의 · Cowork 직접 · Autopilot 직접 |
| 64 | 사람마다 한 명씩, 이름과 모습을 정해 만드는 나만의 AI 동료는? | **Autopilot** | Copilot 정의 · Cowork 정의 · Code 정의 |
| 65 | 한 번에 한 가지 일만 몇 초~몇 분 안에 도와주는 것은? | **Copilot** | Cowork 직접 · Code 정의 · Autopilot 직접 |
| 66 | 메일 승인창에서 '이 받는 사람은 앞으로 묻지 않기'를 고를 수 있는 것은? | **Cowork** | Copilot 직접 · Code 정의 · Autopilot 직접 |
| 67 | 내 기기에서 돌릴지 클라우드에서 돌릴지 골라서 쓸 수 있는 것은? | **Code** | Copilot 정의 · Cowork 정의 · Autopilot 직접 |
| 68 | 자기 이름과 이메일 주소가 있어서 팀원이 내 것과 구분해 볼 수 있는 AI는? | **Autopilot** | Copilot 정의 · Cowork 직접 · Code 정의 |
| 69 | Word·Excel 같은 문서 앱 안에서 바로 불러 쓰는 AI는? | **Copilot** | Cowork 목록 · Code 목록 · Autopilot 정의 |
| 70 | 승인창에 '중간·높음' 같은 위험도 표시가 붙는 것은? | **Cowork** | Copilot 정의 · Code 목록 · Autopilot 목록 |
| 71 | 만든 프로그램의 원본 코드를 열어 보고 직접 고치는 '코드 보기'가 있는 것은? | **Code** | Copilot 정의 · Cowork 정의 · Autopilot 직접 |
| 72 | 행동하기 전에 별도의 AI가 '내 요청과 맞는지' 먼저 검토하는 것은? | **Autopilot** | Copilot 정의 · Cowork 정의 · Code 정의 |
| 73 | Forms 앱 안에서 설문·투표 질문 초안을 바로 써 주는 것은? | **Copilot** | Cowork 목록 · Code 목록 · Autopilot 목록 |
| 74 | 메일이 오면 알아서 시작하는 작업이 기본은 '초안만 쓰고 승인 대기'인 것은? | **Cowork** | Copilot 정의 · Code 목록 · Autopilot 직접 |
| 75 | 내 기기에서 돌 때 허용한 폴더·인터넷 주소 밖은 막는 '샌드박스'가 있는 것은? | **Code** | Copilot 정의 · Cowork 직접 · Autopilot 직접 |
| 76 | 승인 요청이 나와 1:1 인 Teams 채팅방으로 오는 것은? | **Autopilot** | Copilot 정의 · Cowork 목록 · Code 목록 |
| 77 | 미리보기 화면의 요소를 직접 골라 가리키며 '이걸 바꿔 줘'라고 말할 수 있는 것은? | **Code** | Copilot 정의 · Cowork 정의 · Autopilot 직접 |
| 78 | 회사가 사람 계정과 따로, 이 AI만의 신원(ID)으로 권한을 관리하는 것은? | **Autopilot** | Copilot 정의 · Cowork 직접 · Code 정의 |

## 문제마다 근거 (정답 근거 · 다른 세 이름이 아닌 근거)

### 61. 한 대화 안에서 답과 글만 만들고, 대신 행동은 하지 않는 것은?

**정답: Copilot**

- 화면에 나오는 해설: Copilot 채팅은 한 대화 안에서 답·글·요약을 만들어 줘요. / 만든 것을 보내거나 실행하는 일은 내가 직접 해요. / Copilot 은 질문에 답하고 글·초안을 써 주는 AI 채팅이에요.
- 정답(Copilot) 근거: Copilot Chat 은 한 대화 안에서 내용과 인사이트를 만들고, 행동을 대신하는 것은 Cowork 라고 문서가 구분해요.
  - “Cowork completes multistep work across Microsoft 365 by taking action on your behalf, while Copilot Chat helps you generate content and insights within a single conversation.” <https://learn.microsoft.com/en-us/copilot/cowork/cowork-faq>
  - “Copilot Chat helps you think through your work, supports fast, single-step inputs, and generates output for you to act on.” <https://learn.microsoft.com/en-us/copilot/cowork/cowork-faq>

| 아닌 이름 | 근거 강도 | 문서가 말하는 것 | 원문 | 쪽 |
| --- | --- | --- | --- | --- |
| Cowork | 직접 | Cowork 는 행동을 내 대신 한다고 같은 문장에서 직접 대비돼요. | “Cowork completes multistep work across Microsoft 365 by taking action on your behalf” | <https://learn.microsoft.com/en-us/copilot/cowork/cowork-faq> |
| Code | 정의 | Code 는 소프트웨어를 만들고 내 대신 실행하는 AI 로 정의돼요. | “It writes and runs software on your behalf” | <https://learn.microsoft.com/en-us/copilot/code/responsible-ai/copilot-code-application-card> |
| Autopilot | 직접 | Autopilot 은 단계마다 시키지 않아도 백그라운드에서 일을 이어 간다고 직접 적혀 있어요. | “Autopilot can keep working in the background without you prompting each individual step.” | <https://learn.microsoft.com/en-us/copilot/autopilot/faq> |

### 62. 메일을 보내기 전에 미리보기를 보여 주고, 내가 승인해야 보내는 것은?

**정답: Cowork**

- 화면에 나오는 해설: Cowork 는 메일 보내기 같은 중요한 행동 전에 승인을 물어요. / 보낼 내용을 미리 보고 보내기·취소를 골라요. / Cowork 는 여러 단계의 일을 내 대신 해 주는 AI예요.
- 정답(Cowork) 근거: Cowork 는 내 승인 없이는 행동하지 않고, 메일·Teams 같은 행동은 내용을 미리 보여 줘요.
  - “Cowork doesn't take actions without your approval.” <https://learn.microsoft.com/en-us/copilot/cowork/get-started>
  - “Before performing sensitive actions such as sending an email, posting in Teams, or scheduling a meeting, Cowork presents an approval dialog showing a preview of the content.” <https://learn.microsoft.com/en-us/copilot/cowork/responsible-ai/copilot-cowork-application-card>

| 아닌 이름 | 근거 강도 | 문서가 말하는 것 | 원문 | 쪽 |
| --- | --- | --- | --- | --- |
| Copilot | 직접 | Copilot 채팅은 결과물만 만들고 행동은 내가 한다고 적혀 있어요(보내는 행동이 없어요). | “Copilot Chat helps you think through your work, supports fast, single-step inputs, and generates output for you to act on.” | <https://learn.microsoft.com/en-us/copilot/cowork/cowork-faq> |
| Code | 정의 | Code 는 소프트웨어 만들기가 중심이고, 메일 보내기 같은 일은 Cowork 의 일로 구분돼요. | “Copilot Code focuses on building software—writing, previewing, and iterating on projects.” | <https://learn.microsoft.com/en-us/copilot/code/code-faq> |
| Autopilot | 직접 | 요청과 맞는 행동은 승인 요청 없이 바로 실행된다고 직접 적혀 있어요. | “If the action matches your request, it runs without an approval request.” | <https://learn.microsoft.com/en-us/copilot/autopilot/approval> |

### 63. 내 PC에서 고른 프로젝트 폴더 안의 파일을 읽고 쓰며 일하는 것은?

**정답: Code**

- 화면에 나오는 해설: Code 는 내 기기에서 고른 프로젝트 폴더 안에서 일해요. / 폴더 밖은 내가 허락해야 읽고 쓸 수 있어요. / Code 는 말로 설명한 프로그램을 만들어 주는 AI예요.
- 정답(Code) 근거: Code 는 내 기기의 내가 고른 프로젝트 폴더에서 돌 수 있고, 폴더 밖은 명시적 동의가 필요해요.
  - “On your own device, in a project folder you choose.” <https://learn.microsoft.com/en-us/copilot/code/overview>
  - “Folder access : When you pick a folder to work in, Copilot Code can read and write within that folder. Any other location needs your explicit consent.” <https://learn.microsoft.com/en-us/copilot/code/overview>

| 아닌 이름 | 근거 강도 | 문서가 말하는 것 | 원문 | 쪽 |
| --- | --- | --- | --- | --- |
| Copilot | 정의 | Copilot 채팅은 내가 프롬프트로 직접 건넨 내용을 쓴다고 정의돼요(폴더 안에서 일하는 방식이 아니에요). | “Copilot Chat can use organizational content, but you must explicitly provide that content with your prompt.” | <https://learn.microsoft.com/en-us/copilot/plan/copilot-overview> |
| Cowork | 직접 | Cowork 는 내 기기의 파일에 접근하거나 고칠 수 없고 OneDrive·SharePoint 파일로 일한다고 직접 적혀 있어요. | “Cowork can't access or edit files stored locally on your device. It works with files in OneDrive and SharePoint.” | <https://learn.microsoft.com/en-us/copilot/cowork/cowork-faq> |
| Autopilot | 직접 | Autopilot 은 내 기기의 폴더와 앱에 접근할 수 없다고 직접 적혀 있어요. | “Autopilot can't access your local folders or installed apps.” | <https://learn.microsoft.com/en-us/copilot/autopilot/faq> |

### 64. 사람마다 한 명씩, 이름과 모습을 정해 만드는 나만의 AI 동료는?

**정답: Autopilot**

- 화면에 나오는 해설: Autopilot 은 한 사람이 한 명만 만들 수 있어요. / 이름과 모습을 정하면 팀원이 보는 곳에 그대로 나와요. / Autopilot 은 시키지 않아도 계속 챙겨 주는 나만의 AI 동료예요.
- 정답(Autopilot) 근거: Autopilot 은 사람마다 하나만 만들고, 만들 때 이름과 모습을 정하며 동료가 Copilot·Teams·Outlook 에서 봐요.
  - “You can have one Autopilot.” <https://learn.microsoft.com/en-us/copilot/autopilot/get-started>
  - “Choose a name and appearance. Coworkers see them in Microsoft Copilot, Microsoft Teams, and Outlook.” <https://learn.microsoft.com/en-us/copilot/autopilot/get-started>

| 아닌 이름 | 근거 강도 | 문서가 말하는 것 | 원문 | 쪽 |
| --- | --- | --- | --- | --- |
| Copilot | 정의 | Copilot 채팅은 Microsoft 365 라이선스에 기본으로 들어 있는 채팅이고, 이름을 지어 만드는 것이 아니에요. | “Copilot Chat (Basic) is the standalone baseline experience included with eligible Microsoft 365 licenses.” | <https://learn.microsoft.com/en-us/copilot/plan/copilot-overview> |
| Cowork | 정의 | Cowork 는 Copilot 의 토글(탭)로 열어 쓰는 기능이에요. | “Select Cowork in the top toggle next to Chat.” | <https://learn.microsoft.com/en-us/copilot/cowork/get-started> |
| Code | 정의 | Code 는 Copilot 앱의 별도 탭이에요. | “Copilot Code is a separate tab in the Microsoft Copilot app, alongside Home.” | <https://learn.microsoft.com/en-us/copilot/code/overview> |

### 65. 한 번에 한 가지 일만 몇 초~몇 분 안에 도와주는 것은?

**정답: Copilot**

- 화면에 나오는 해설: Copilot 채팅은 한 단계짜리 도움을 몇 초~몇 분에 줘요. / 여러 단계의 일은 Cowork 처럼 몇 분~몇 시간 걸려요. / Copilot 은 질문에 답하고 글·초안을 써 주는 AI 채팅이에요.
- 정답(Copilot) 근거: Copilot Chat 은 한 단계·한 대화, 몇 초~몇 분의 도움이고 Cowork 는 여러 단계, 몇 분~몇 시간이라고 문서가 비교해요.
  - “Single step, single conversation” <https://learn.microsoft.com/en-us/copilot/cowork/cowork-faq>
  - “Seconds to minutes” <https://learn.microsoft.com/en-us/copilot/cowork/cowork-faq>
  - “Fast, focused, single task support” <https://learn.microsoft.com/en-us/copilot/cowork/cowork-faq>

| 아닌 이름 | 근거 강도 | 문서가 말하는 것 | 원문 | 쪽 |
| --- | --- | --- | --- | --- |
| Cowork | 직접 | Cowork 는 여러 단계 작업이고 몇 분~몇 시간이 걸린다고 같은 표에서 직접 대비돼요. | “Minutes to hours (autonomous execution)” | <https://learn.microsoft.com/en-us/copilot/cowork/cowork-faq> |
| Code | 정의 | Code 는 설명을 여러 단계로 나눠 차례로 처리해 소프트웨어를 만든다고 정의돼요. | “Planning: Copilot Code decomposes a natural language description into the steps needed to build the software and works through them” | <https://learn.microsoft.com/en-us/copilot/code/responsible-ai/copilot-code-application-card> |
| Autopilot | 직접 | Copilot Chat 은 질문·대화용, Autopilot 은 계속 이어지는 일용이라고 직접 구분돼요. | “Use Autopilot when you want ongoing follow-through, recurring work, and continuity across conversations.” | <https://learn.microsoft.com/en-us/copilot/autopilot/faq> |

### 66. 메일 승인창에서 '이 받는 사람은 앞으로 묻지 않기'를 고를 수 있는 것은?

**정답: Cowork**

- 화면에 나오는 해설: Cowork 의 메일 승인창에는 '다시 묻지 않기' 선택이 있어요. / 특정 받는 사람·도메인·항상 중에서 범위를 골라요. / Cowork 는 여러 단계의 일을 내 대신 해 주는 AI예요.
- 정답(Cowork) 근거: Cowork 는 이메일·Teams 승인에서 받는 사람 한 명, 도메인, 항상 중 범위를 골라 이후 확인을 건너뛸 수 있어요.
  - “only for a specific recipient, only for a domain, or always for that action” <https://learn.microsoft.com/en-us/copilot/cowork/cowork-faq>

| 아닌 이름 | 근거 강도 | 문서가 말하는 것 | 원문 | 쪽 |
| --- | --- | --- | --- | --- |
| Copilot | 직접 | Copilot 채팅은 결과물만 만들고 행동은 내가 한다고 적혀 있어요(보내는 행동이 없어요). | “Copilot Chat helps you think through your work, supports fast, single-step inputs, and generates output for you to act on.” | <https://learn.microsoft.com/en-us/copilot/cowork/cowork-faq> |
| Code | 정의 | Code 의 승인은 폴더 밖 접근·네트워크 연결·터미널 명령에 대한 것이고, 받는 사람 단위가 아니에요. | “Copilot Code asks for your approval before it reaches outside that folder, makes a network connection, or runs a terminal command.” | <https://learn.microsoft.com/en-us/copilot/code/overview> |
| Autopilot | 직접 | Autopilot 승인 카드에는 항상 허용 선택이 없고 비슷한 행동도 매번 다시 검토한다고 직접 적혀 있어요. | “There's no option to always allow an action, so a similar action later is checked again.” | <https://learn.microsoft.com/en-us/copilot/autopilot/approval> |

### 67. 내 기기에서 돌릴지 클라우드에서 돌릴지 골라서 쓸 수 있는 것은?

**정답: Code**

- 화면에 나오는 해설: Code 는 내 기기와 클라우드 중 돌릴 곳을 골라요. / 내 기기는 내 파일을 다룰 때, 클라우드는 팀과 나눌 때 좋아요. / Code 는 말로 설명한 프로그램을 만들어 주는 AI예요.
- 정답(Code) 근거: Code 는 내 기기(로컬)와 클라우드 두 곳에서 돌 수 있고 프로젝트에 맞게 고를 수 있어요.
  - “Copilot Code can run in two places. You choose which one fits your project.” <https://learn.microsoft.com/en-us/copilot/code/overview>
  - “Use the cloud when you want to share projects with your coworkers.” <https://learn.microsoft.com/en-us/copilot/code/overview>

| 아닌 이름 | 근거 강도 | 문서가 말하는 것 | 원문 | 쪽 |
| --- | --- | --- | --- | --- |
| Copilot | 정의 | Copilot 채팅은 늘 켜져 있는 AI 서비스로 정의되고, 돌릴 곳을 고르는 설명이 없어요. | “Always-on AI for drafting, summarizing, answering questions” | <https://learn.microsoft.com/en-us/copilot/cowork/cowork-faq> |
| Cowork | 정의 | Cowork 는 보호된 격리 환경에서 돌아간다고만 적혀 있고 돌릴 곳을 고르는 설명은 없어요. | “Cowork runs in a secure, isolated environment.” | <https://learn.microsoft.com/en-us/copilot/cowork/cowork-faq> |
| Autopilot | 직접 | Autopilot 은 클라우드에서 돌아서 노트북이 닫히거나 꺼져도 계속 일한다고 직접 적혀 있어요. | “Autopilot runs in the cloud, so it can keep working and complete tasks even if you close the Copilot app or your laptop is closed or turned off.” | <https://learn.microsoft.com/en-us/copilot/autopilot/faq> |

### 68. 자기 이름과 이메일 주소가 있어서 팀원이 내 것과 구분해 볼 수 있는 AI는?

**정답: Autopilot**

- 화면에 나오는 해설: Autopilot 은 자기만의 이름·그림·이메일 주소가 있어요. / Teams·Outlook 에서 팀원이 내 일과 구분해 볼 수 있어요. / Autopilot 은 시키지 않아도 계속 챙겨 주는 나만의 AI 동료예요.
- 정답(Autopilot) 근거: Autopilot 의 업무용 신원(이름·이메일)으로 팀원이 Teams·Outlook 에서 Autopilot 이 한 일과 내 일을 구분해요.
  - “Its workplace identity lets teammates recognize its contributions in Teams and Outlook and distinguish them from yours.” <https://learn.microsoft.com/en-us/copilot/autopilot/faq>
  - “Autopilot has its own name, avatar, and email address, and appears alongside you in Copilot, Teams, and Outlook so teammates can tell its work apart from yours.” <https://learn.microsoft.com/en-us/copilot/autopilot/microsoft-autopilot-application-card>

| 아닌 이름 | 근거 강도 | 문서가 말하는 것 | 원문 | 쪽 |
| --- | --- | --- | --- | --- |
| Copilot | 정의 | Copilot 채팅은 사용자 권한 범위 안에서 쓰는 도구로 정의되고 자기 계정은 없어요. | “Access scoped by user permissions (security and compliance enforced)” | <https://learn.microsoft.com/en-us/copilot/plan/copilot-overview> |
| Cowork | 직접 | Cowork 의 모든 행동은 내 Microsoft 365 계정으로 승인된다고 직접 적혀 있어요(자기 이름·주소가 아니에요). | “Every action Cowork takes is authorized through your Microsoft 365 account.” | <https://learn.microsoft.com/en-us/copilot/cowork/cowork-faq> |
| Code | 정의 | Code 는 내 허락 아래 내 업무(조직) 계정으로 일해요. | “with your permission and using your organization (work) account” | <https://learn.microsoft.com/en-us/copilot/code/responsible-ai/copilot-code-application-card> |

### 69. Word·Excel 같은 문서 앱 안에서 바로 불러 쓰는 AI는?

**정답: Copilot**

- 화면에 나오는 해설: Copilot 은 Word·Excel·PowerPoint 앱 안에 들어 있어요. / 문서 쓰기·요약, 표 분석을 앱 화면에서 바로 도와줘요. / Copilot 은 질문에 답하고 글·초안을 써 주는 AI 채팅이에요.
- 정답(Copilot) 근거: Copilot 은 Word(문서 쓰기·요약)와 Excel(데이터 분석·수식) 같은 Microsoft 365 앱 안의 기능으로 적혀 있어요.
  - “Word: Draft, rewrite, and summarize documents” <https://learn.microsoft.com/en-us/copilot/plan/copilot-overview>
  - “Excel: Analyze data, generate insights, create formulas and visuals” <https://learn.microsoft.com/en-us/copilot/plan/copilot-overview>

| 아닌 이름 | 근거 강도 | 문서가 말하는 것 | 원문 | 쪽 |
| --- | --- | --- | --- | --- |
| Cowork | 목록 | Cowork 를 쓰는 곳은 브라우저·Outlook·Teams·Copilot 앱이고, Word·Excel 앱 안은 목록에 없어요. | “Cowork works in your browser at copilot.cloud.microsoft, in Outlook and Teams, in the Microsoft Copilot desktop app for Windows and macOS, and in the Microsoft Copilot mobile app for iPhone and Android.” | <https://learn.microsoft.com/en-us/copilot/cowork/get-started> |
| Code | 목록 | Code 를 쓰는 곳은 Copilot 데스크톱 앱과 웹(클라우드)이고, Word·Excel 앱 안은 목록에 없어요. | “Copilot Code is available in the Microsoft Copilot desktop app for Windows and Mac, and for cloud development on the web.” | <https://learn.microsoft.com/en-us/copilot/code/overview> |
| Autopilot | 정의 | Copilot 의 Office 연동이 Autopilot 에 그대로 있는 것은 아니라고 적혀 있어요. | “Office integration in Copilot doesn't mean every Office capability is available in Autopilot.” | <https://learn.microsoft.com/en-us/copilot/autopilot/faq> |

### 70. 승인창에 '중간·높음' 같은 위험도 표시가 붙는 것은?

**정답: Cowork**

- 화면에 나오는 해설: Cowork 는 중간·높음 위험의 행동에 위험도를 표시해요. / 위험도를 보고 영향을 가늠한 뒤 승인할지 정해요. / Cowork 는 여러 단계의 일을 내 대신 해 주는 AI예요.
- 정답(Cowork) 근거: Cowork 의 중간·높음 위험 행동 승인에는 위험도 표시가 포함돼요.
  - “Approvals for medium and high risk actions include a risk level indicator so you can gauge the impact.” <https://learn.microsoft.com/en-us/copilot/cowork/cowork-faq>

| 아닌 이름 | 근거 강도 | 문서가 말하는 것 | 원문 | 쪽 |
| --- | --- | --- | --- | --- |
| Copilot | 정의 | Copilot 채팅은 결과물만 만들고 행동은 내가 한다고 적혀 있어요(승인할 행동이 없어요). | “Copilot Chat helps you think through your work, supports fast, single-step inputs, and generates output for you to act on.” | <https://learn.microsoft.com/en-us/copilot/cowork/cowork-faq> |
| Code | 목록 | Code 의 허락 창은 하는 일을 쉬운 말로 설명한다고만 적혀 있고 위험도 표시는 없어요. | “Consent prompts describe what's happening in plain language.” | <https://learn.microsoft.com/en-us/copilot/code/code-faq> |
| Autopilot | 목록 | Autopilot 승인 카드 항목은 일·받는 사람·미리보기·내 요청·이유이고, 위험도 표시는 목록에 없어요. | “Why you're being asked, except for payments and other actions that always need approval.” | <https://learn.microsoft.com/en-us/copilot/autopilot/approval> |

### 71. 만든 프로그램의 원본 코드를 열어 보고 직접 고치는 '코드 보기'가 있는 것은?

**정답: Code**

- 화면에 나오는 해설: Code 의 화면에서 '코드 보기'로 바꾸면 만든 파일이 보여요. / 그 파일을 내가 직접 고칠 수도 있어요. / Code 는 말로 설명한 프로그램을 만들어 주는 AI예요.
- 정답(Code) 근거: Code 의 캔버스에는 만든 파일의 원본 코드를 보고 고치는 Code view 가 있어요.
  - “Code view : Switch to the raw code to see and edit the files Copilot Code generated.” <https://learn.microsoft.com/en-us/copilot/code/overview>

| 아닌 이름 | 근거 강도 | 문서가 말하는 것 | 원문 | 쪽 |
| --- | --- | --- | --- | --- |
| Copilot | 정의 | Copilot 채팅은 대화 안에서 내용과 인사이트를 만드는 도구로 정의돼요. | “Copilot Chat helps you generate content and insights within a single conversation” | <https://learn.microsoft.com/en-us/copilot/cowork/cowork-faq> |
| Cowork | 정의 | Cowork 의 앱 만들기는 코드를 쓰지 않고 대화로 만들고 고치는 방식이고, 코드 보기 기능은 적혀 있지 않아요. | “The built-in App skill in Copilot Cowork helps you create lightweight, interactive apps without writing code.” | <https://learn.microsoft.com/en-us/copilot/cowork/cowork-build-apps> |
| Autopilot | 직접 | 소프트웨어 작업은 Autopilot 기능이 자동으로 아니라고 직접 적혀 있어요. | “software tasks and parallel agents described for Code or GitHub Copilot aren't automatically Autopilot features” | <https://learn.microsoft.com/en-us/copilot/autopilot/faq> |

### 72. 행동하기 전에 별도의 AI가 '내 요청과 맞는지' 먼저 검토하는 것은?

**정답: Autopilot**

- 화면에 나오는 해설: Autopilot 은 두 번째 AI가 행동 전에 요청과 맞는지 봐요. / 맞으면 바로 실행하고, 다르면 승인 카드를 보내 줘요. / Autopilot 은 시키지 않아도 계속 챙겨 주는 나만의 AI 동료예요.
- 정답(Autopilot) 근거: Autopilot 은 두 번째 AI 모델이 Autopilot 의 행동을 실행 전에 검토해요.
  - “Autopilot uses a second AI model that reviews Autopilot's actions before they run.” <https://learn.microsoft.com/en-us/copilot/autopilot/approval>

| 아닌 이름 | 근거 강도 | 문서가 말하는 것 | 원문 | 쪽 |
| --- | --- | --- | --- | --- |
| Copilot | 정의 | Copilot 채팅은 결과물만 만들고 행동은 내가 한다고 적혀 있어요. | “Copilot Chat helps you think through your work, supports fast, single-step inputs, and generates output for you to act on.” | <https://learn.microsoft.com/en-us/copilot/cowork/cowork-faq> |
| Cowork | 정의 | Cowork 는 중요한 행동 전에 나에게 승인 창을 띄우는 방식이에요(다른 AI 검토가 아니에요). | “Before Cowork takes a sensitive action like sending an email or posting in Teams, it displays an approval prompt.” | <https://learn.microsoft.com/en-us/copilot/cowork/cowork-faq> |
| Code | 정의 | Code 는 폴더 밖 접근·네트워크·명령 실행 전에 나에게 승인을 물어요. | “Copilot Code asks for your approval before it reaches outside that folder, makes a network connection, or runs a terminal command.” | <https://learn.microsoft.com/en-us/copilot/code/overview> |

### 73. Forms 앱 안에서 설문·투표 질문 초안을 바로 써 주는 것은?

**정답: Copilot**

- 화면에 나오는 해설: Copilot 은 Forms 앱 안에서 설문·투표 질문을 써 줘요. / Word·Excel·Outlook·Teams 같은 여러 앱에도 들어 있어요. / Copilot 은 질문에 답하고 글·초안을 써 주는 AI 채팅이에요.
- 정답(Copilot) 근거: Copilot 은 Forms 에서 설문·투표 질문 초안을 쓰는 기능이 있다고 적혀 있어요.
  - “Forms: Draft questions to create surveys, polls and other forms” <https://learn.microsoft.com/en-us/copilot/plan/copilot-overview>

| 아닌 이름 | 근거 강도 | 문서가 말하는 것 | 원문 | 쪽 |
| --- | --- | --- | --- | --- |
| Cowork | 목록 | Cowork 를 쓰는 곳은 브라우저·Outlook·Teams·Copilot 앱이고, Forms 안은 목록에 없어요. | “Cowork works in your browser at copilot.cloud.microsoft, in Outlook and Teams, in the Microsoft Copilot desktop app for Windows and macOS, and in the Microsoft Copilot mobile app for iPhone and Android.” | <https://learn.microsoft.com/en-us/copilot/cowork/get-started> |
| Code | 목록 | Code 를 쓰는 곳은 Copilot 데스크톱 앱과 웹(클라우드)이고, Forms 안은 목록에 없어요. | “Copilot Code is available in the Microsoft Copilot desktop app for Windows and Mac, and for cloud development on the web.” | <https://learn.microsoft.com/en-us/copilot/code/overview> |
| Autopilot | 목록 | Autopilot 을 쓰는 곳은 Copilot·Teams·모바일 앱이고, Forms 안은 목록에 없어요. | “You can work with Autopilot in these places:” | <https://learn.microsoft.com/en-us/copilot/autopilot/get-started> |

### 74. 메일이 오면 알아서 시작하는 작업이 기본은 '초안만 쓰고 승인 대기'인 것은?

**정답: Cowork**

- 화면에 나오는 해설: Cowork 는 메일이 오는 것을 신호로 작업을 시작할 수 있어요. / 기본은 초안만 써 두고, 보내기 전에 내 승인을 기다려요. / Cowork 는 여러 단계의 일을 내 대신 해 주는 AI예요.
- 정답(Cowork) 근거: Cowork 의 이벤트 작업(메일·Teams 메시지가 오면 실행)은 기본적으로 초안을 만들고 승인을 받는 방식이에요.
  - “Event-driven tasks default to draft-and-approve.” <https://learn.microsoft.com/en-us/copilot/cowork/use-cowork>
  - “When a task would send an email, post a message, or change a shared system, Cowork prepares the action and asks for your approval before it happens.” <https://learn.microsoft.com/en-us/copilot/cowork/use-cowork>

| 아닌 이름 | 근거 강도 | 문서가 말하는 것 | 원문 | 쪽 |
| --- | --- | --- | --- | --- |
| Copilot | 정의 | Copilot 채팅은 내가 입력한 것에 답하고 결과물을 만드는 도구로 적혀 있어요. | “Copilot Chat helps you think through your work, supports fast, single-step inputs, and generates output for you to act on.” | <https://learn.microsoft.com/en-us/copilot/cowork/cowork-faq> |
| Code | 목록 | Code 자동화는 일정이나 내가 시작할 때만 실행된다고 적혀 있고, 메일이 오면 시작하는 방식은 없어요. | “An automation is a saved task that Code runs on your device, either on a schedule or whenever you start it.” | <https://learn.microsoft.com/en-us/copilot/code/code-automations> |
| Autopilot | 직접 | Autopilot 은 단계마다 묻지 않고 일을 끝낼 수 있다고 직접 적혀 있어요. | “It can. Autopilot can complete tasks without asking you at each step.” | <https://learn.microsoft.com/en-us/copilot/autopilot/faq> |

### 75. 내 기기에서 돌 때 허용한 폴더·인터넷 주소 밖은 막는 '샌드박스'가 있는 것은?

**정답: Code**

- 화면에 나오는 해설: Code 가 내 기기에서 돌 때 '샌드박스'가 범위를 지켜 줘요. / 읽고 쓸 폴더와 접속할 주소를 허용한 만큼만 열어요. / Code 는 말로 설명한 프로그램을 만들어 주는 AI예요.
- 정답(Code) 근거: Code 가 내 기기에서 프로젝트를 돌릴 때 샌드박스가 읽기·변경·네트워크 접근을 허용한 범위로 제한해요.
  - “When Copilot Code runs a project on your device, the Sandbox limits what it can read, change, and reach on the network to what you and your organization allow.” <https://learn.microsoft.com/en-us/copilot/code/code-secure-local-execution>

| 아닌 이름 | 근거 강도 | 문서가 말하는 것 | 원문 | 쪽 |
| --- | --- | --- | --- | --- |
| Copilot | 정의 | Copilot 채팅은 내 기기에서 프로젝트를 돌리는 도구가 아니고 내가 건넨 내용으로 답해요. | “Copilot Chat can use organizational content, but you must explicitly provide that content with your prompt.” | <https://learn.microsoft.com/en-us/copilot/plan/copilot-overview> |
| Cowork | 직접 | Cowork 는 내 기기의 파일에 접근할 수 없고 OneDrive·SharePoint 에서 일한다고 직접 적혀 있어요. | “Cowork can't access or edit files stored locally on your device.” | <https://learn.microsoft.com/en-us/copilot/cowork/cowork-faq> |
| Autopilot | 직접 | Autopilot 의 클라우드 작업 공간은 내 기기와 분리돼 있고 내 폴더·앱에 접근할 수 없다고 직접 적혀 있어요. | “It is separate from your local device; Autopilot can't access your local folders or apps.” | <https://learn.microsoft.com/en-us/copilot/autopilot/overview> |

### 76. 승인 요청이 나와 1:1 인 Teams 채팅방으로 오는 것은?

**정답: Autopilot**

- 화면에 나오는 해설: Autopilot 은 나와 1:1 인 Teams 채팅으로 승인 카드를 보내요. / 허용을 누르면 한 번만 실행되고, 거부하면 취소돼요. / Autopilot 은 시키지 않아도 계속 챙겨 주는 나만의 AI 동료예요.
- 정답(Autopilot) 근거: Autopilot 의 승인 카드는 나와 Autopilot 의 1:1 Teams 채팅에 나타나요.
  - “An approval card appears in your one-on-one Teams chat with Autopilot.” <https://learn.microsoft.com/en-us/copilot/autopilot/approval>

| 아닌 이름 | 근거 강도 | 문서가 말하는 것 | 원문 | 쪽 |
| --- | --- | --- | --- | --- |
| Copilot | 정의 | Copilot 채팅은 결과물만 만들고 행동은 내가 한다고 적혀 있어요(승인할 행동이 없어요). | “Copilot Chat helps you think through your work, supports fast, single-step inputs, and generates output for you to act on.” | <https://learn.microsoft.com/en-us/copilot/cowork/cowork-faq> |
| Cowork | 목록 | Cowork 승인은 작업 중 나타나는 승인창에서 하고, Teams 1:1 채팅으로 보낸다는 설명은 없어요. | “When you need an approval, a dialog appears with the details of the action Cowork wants to take.” | <https://learn.microsoft.com/en-us/copilot/cowork/use-cowork> |
| Code | 목록 | Code 자동화는 허락 대기 상태에서 Code 안의 채팅으로 열어 허락한다고 적혀 있어요. | “The run's status changes to Waiting for consent. Open the automation and select Open as Chat to review and approve the request.” | <https://learn.microsoft.com/en-us/copilot/code/code-faq> |

### 77. 미리보기 화면의 요소를 직접 골라 가리키며 '이걸 바꿔 줘'라고 말할 수 있는 것은?

**정답: Code**

- 화면에 나오는 해설: Code 는 만드는 중인 화면을 대화 옆에 바로 보여 줘요. / 화면의 요소를 골라 가리킨 뒤 바꿀 내용을 말해요. / Code 는 말로 설명한 프로그램을 만들어 주는 AI예요.
- 정답(Code) 근거: Code 의 캔버스에서는 요소를 선택해 가리키고 바꿀 내용을 말할 수 있어요.
  - “Direct interaction : Select an element on the canvas to point Copilot Code at it, then describe the change you want.” <https://learn.microsoft.com/en-us/copilot/code/overview>

| 아닌 이름 | 근거 강도 | 문서가 말하는 것 | 원문 | 쪽 |
| --- | --- | --- | --- | --- |
| Copilot | 정의 | Copilot 채팅은 대화 안에서 내용과 인사이트를 만드는 도구로 정의돼요(화면을 만들어 보여 주지 않아요). | “Copilot Chat helps you generate content and insights within a single conversation” | <https://learn.microsoft.com/en-us/copilot/cowork/cowork-faq> |
| Cowork | 정의 | Cowork 앱은 대화를 이어 가며 바꿔 달라고 말하는 방식이라고만 적혀 있고, 화면 요소를 골라 가리키는 기능은 없어요. | “Continue the conversation and ask Cowork to change the app.” | <https://learn.microsoft.com/en-us/copilot/cowork/cowork-build-apps> |
| Autopilot | 직접 | 소프트웨어 작업은 Autopilot 기능이 자동으로 아니라고 직접 적혀 있어요. | “software tasks and parallel agents described for Code or GitHub Copilot aren't automatically Autopilot features” | <https://learn.microsoft.com/en-us/copilot/autopilot/faq> |

### 78. 회사가 사람 계정과 따로, 이 AI만의 신원(ID)으로 권한을 관리하는 것은?

**정답: Autopilot**

- 화면에 나오는 해설: Autopilot 은 자기만의 Microsoft Entra 신원이 있어요. / 그래서 회사가 이 AI의 접근 권한을 따로 관리해요. / Autopilot 은 시키지 않아도 계속 챙겨 주는 나만의 AI 동료예요.
- 정답(Autopilot) 근거: Autopilot 의 Microsoft Entra 신원으로 조직이 이 에이전트의 접근을 따로 관리할 수 있어요.
  - “Its Microsoft Entra identity also lets your organization manage access for the agent.” <https://learn.microsoft.com/en-us/copilot/autopilot/faq>

| 아닌 이름 | 근거 강도 | 문서가 말하는 것 | 원문 | 쪽 |
| --- | --- | --- | --- | --- |
| Copilot | 정의 | Copilot 채팅은 사용자 권한 범위 안에서 쓰는 도구로 정의돼요. | “Access scoped by user permissions (security and compliance enforced)” | <https://learn.microsoft.com/en-us/copilot/plan/copilot-overview> |
| Cowork | 직접 | Cowork 는 내 권한을 물려받아 내가 이미 접근할 수 있는 것에만 접근한다고 직접 적혀 있어요. | “Cowork inherits your permissions, so it can access only the files and emails you can already access.” | <https://learn.microsoft.com/en-us/copilot/cowork/cowork-faq> |
| Code | 정의 | Code 는 내 업무(Entra) 계정으로 로그인해 쓰는 것이 기본이에요. | “For work accounts, a Microsoft Entra (work) account is the default and only required sign-in.” | <https://learn.microsoft.com/en-us/copilot/code/code-requirements> |

## 뺀 문제와 이유

문서가 이름을 가르지 못하는 소재(둘 이상의 이름이 해요)와 근거가 약한 것은 문제로 쓰지 않았어요.

| 소재 | 해당하는 이름 | 뺀 이유 | 원문 · 쪽 |
| --- | --- | --- | --- |
| 상황에 알맞은 도구 고르기 문제 전부 (옛 문제 형식) | Cowork · Autopilot (· Copilot) | "회의 5분 전이에요", "받은편지함을 정리하고 싶어요" 같은 상황은 다른 이름(특히 Cowork·Autopilot)도 할 수 있어서 정답이 하나로 가려지지 않아요. 그래서 상황 형식은 모두 버리고 개념으로 바꿨어요. | “You can ask Autopilot to prepare a meeting brief, find meeting times, draft an invitation, review upcoming deliverables, or create calendar time for a task.” <https://learn.microsoft.com/en-us/copilot/autopilot/faq><br>“Prep for a meeting” <https://learn.microsoft.com/en-us/copilot/cowork/use-cowork><br>“Organize my inbox” <https://learn.microsoft.com/en-us/copilot/cowork/use-cowork> |
| "샌드박스에서 돌아가고 클라우드에서 돌아가며 복잡한 작업을 돕는 제품" (사용자 예시) | Cowork · Code · Autopilot | 문서상 Cowork 만의 특징이 아니에요. Cowork 도 격리 환경이고, Code 는 클라우드 격리 환경과 별도의 Sandbox 문서가 있고, Autopilot 도 격리 실행 환경과 Microsoft 가 관리하는 클라우드 환경이 있어요. 그래서 이 표현은 문제로 쓰지 않았어요. "내 기기에서 돌 때 막는 샌드박스"(Code)로만 물었어요. | “Cowork runs in a secure, isolated environment.” <https://learn.microsoft.com/en-us/copilot/cowork/cowork-faq><br>“In a secure, isolated environment in the cloud.” <https://learn.microsoft.com/en-us/copilot/code/overview><br>“the Sandbox limits what it can read, change, and reach on the network” <https://learn.microsoft.com/en-us/copilot/code/code-secure-local-execution><br>“Isolated execution environment” <https://learn.microsoft.com/en-us/copilot/autopilot/requirements><br>“Autopilot has a Microsoft-managed cloud environment where it can work with files and carry out tasks.” <https://learn.microsoft.com/en-us/copilot/autopilot/faq> |
| 예약해서 반복 실행하기 | Cowork · Autopilot · Code | Cowork(예약 프롬프트)·Autopilot(루틴)·Code(내 기기 자동화)가 모두 해요. | “You can also schedule prompts to run automatically.” <https://learn.microsoft.com/en-us/copilot/cowork/cowork-faq><br>“It can prepare documents, review accessible conversations, follow up on work, and run recurring tasks through automations.” <https://learn.microsoft.com/en-us/copilot/autopilot/overview><br>“Set up automations that run tasks on your device on a schedule or when you start them” <https://learn.microsoft.com/en-us/copilot/code/overview> |
| 기억(대화가 바뀌어도 이어 가기) | Cowork · Autopilot | Autopilot 은 대화 간 기억이 있고 Cowork 도 기억이 있다고 적혀 있어요(범위는 쪽마다 달라요). | “Saved preferences, decisions, and working context help Autopilot continue work over time.” <https://learn.microsoft.com/en-us/copilot/autopilot/faq><br>“Cowork memory exists.” <https://learn.microsoft.com/en-us/copilot/cowork/cowork-government> |
| 앱을 만들어 공유하기 | Cowork · Code | Code 와 Cowork(App 스킬)가 둘 다 해요. 문서에서 Code 만의 것은 코드 보기·화면 요소 가리키기·내 기기 폴더로 따로 물었어요. | “The built-in App skill in Copilot Cowork helps you create lightweight, interactive apps without writing code.” <https://learn.microsoft.com/en-us/copilot/cowork/cowork-build-apps><br>“Creates apps, dashboards, internal tools, static websites, data transforms, automations, and scripts.” <https://learn.microsoft.com/en-us/copilot/code/overview> |
| 내 PC 의 Edge 브라우저에서 일하기 | Cowork · Autopilot | Cowork 와 Autopilot 이 둘 다 내 기기의 Edge 에서 로그인된 사이트로 일해요. | “Cowork can complete web tasks for you in Microsoft Edge on your device, using the sites you're already signed in to.” <https://learn.microsoft.com/en-us/copilot/cowork/cowork-faq><br>“Autopilot can work in Microsoft Edge on your device, using sites you're already signed in to.” <https://learn.microsoft.com/en-us/copilot/autopilot/faq> |
| GitHub 저장소·풀 리퀘스트 | Code · Cowork(플러그인) | Code 는 GitHub 연결 기능이 있지만, Cowork 의 플러그인 목록에도 GitHub 가 있어요. | “Ask for changes—Copilot Code can create branches, commits, and draft pull requests, and shows their status.” <https://learn.microsoft.com/en-us/copilot/code/overview><br>“AI-driven code creation and pull requests, directly in your Teams conversations.” <https://learn.microsoft.com/en-us/copilot/cowork/cowork-available-plugins> |
| 실행 중 일시정지하기 | Cowork · Autopilot | Cowork(일시정지·다시 시작·취소)와 Autopilot(진행을 보고 멈추거나 방향을 바꿈)이 둘 다 해요. | “Pause (soft) : Cowork finishes what it's currently doing, then pauses before starting the next step.” <https://learn.microsoft.com/en-us/copilot/cowork/use-cowork><br>“Monitor progress and pause or adjust a task when needed.” <https://learn.microsoft.com/en-us/copilot/autopilot/microsoft-autopilot-application-card> |
| OneNote 안에서 계획·아이디어 초안 쓰기 | Copilot · Cowork | Copilot 은 OneNote 앱 안에서 초안을 쓰지만, Cowork 도 OneNote 페이지를 읽고 고치거나 페이지를 추가해요. 읽는 사람이 "OneNote 에 쓰기"로 받아들이면 둘 다 가능해서 뺐어요. | “OneNote: Draft plans, ideas, and lists” <https://learn.microsoft.com/en-us/copilot/plan/copilot-overview><br>“Cowork can find and read OneNote notebooks you can access, summarize pages, and use your notes to carry out related work.” <https://learn.microsoft.com/en-us/copilot/cowork/use-cowork> |
| 사용량 과금·크레딧·요금·라이선스 | 모두 | 이름마다 달라도 자주 바뀌고, Cowork·Code·Autopilot 이 모두 사용량 기준이에요 | |
| 출시 단계(GA·Frontier)·지원 지역·숫자 한도 | 모두 | 자료마다 날짜별로 달라서 시간이 지나면 틀려요. 해설에도 쓰지 않았어요 | |
| 바탕화면에 계속 떠 있는 작은 위젯 | Autopilot | 공식 블로그에만 적혀 있어요(Learn 쪽에는 없음). 원문을 자동으로 대조할 수 없어서 뺐어요 | |
