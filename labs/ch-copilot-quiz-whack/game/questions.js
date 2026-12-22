/*
 * Question bank of the whack-a-mole quiz (challenge 13) — TEXT ONLY. The right answers and the explanations are NOT here:
 * they live in api/src/game-keys/ch-copilot-quiz-whack.json and the server judges every tap (docs/game-challenge.md).
 * Each attempt the server draws 10 of these 30 questions in random order and shuffles the choices of each one.
 * Keep every choice short (it is printed on a mole's sign) and every question to one plain sentence.
 * Every choice is a real product, feature or term; a wrong one is something a beginner could mix up with the right one (docs/whack-question-bank.md).
 * Ids are 31..60 on purpose: a page or an attempt from before this bank (ids 1..30) can never be judged against these answers.
 */
window.WHACK_QUESTIONS = [
  {
    "id": 31,
    "question": "팀원과 에이전트를 초대해 같은 자료를 보며 함께 일하는 공간은 무엇인가요?",
    "choices": [
      "작업 영역",
      "프로젝트",
      "Teams 채널",
      "Pages"
    ]
  },
  {
    "id": 32,
    "question": "원하는 앱이나 대시보드를 말로 설명하면 만들어 주는 Copilot 기능은 무엇인가요?",
    "choices": [
      "Copilot Studio",
      "Copilot 코드",
      "Agent Builder",
      "Planner Agent"
    ]
  },
  {
    "id": 33,
    "question": "Copilot 코드로 만든 앱이 실제로 돌아가는(호스팅되는) 곳은 어디인가요?",
    "choices": [
      "Microsoft 365 관리 센터",
      "Copilot Studio",
      "Managed Runtime",
      "Agent 365 레지스트리"
    ]
  },
  {
    "id": 34,
    "question": "정해 둔 시간마다 Copilot 이 알아서 실행해 주는 기능은 무엇인가요?",
    "choices": [
      "채팅",
      "기술(스킬)",
      "프로젝트",
      "자동화"
    ]
  },
  {
    "id": 35,
    "question": "Copilot 의 자동화는 어떤 기능이 실행해 주나요?",
    "choices": [
      "Cowork",
      "Excel 안의 Copilot",
      "Agent Builder",
      "Copilot Studio"
    ]
  },
  {
    "id": 36,
    "question": "코드를 쓰지 않고 에이전트를 만드는 도구는 무엇인가요?",
    "choices": [
      "Agent 365",
      "Copilot Studio",
      "Copilot 코드",
      "Planner"
    ]
  },
  {
    "id": 37,
    "question": "에이전트를 ‘연결된 에이전트’ 로 붙이려면, 붙일 에이전트를 먼저 어떻게 해야 하나요?",
    "choices": [
      "링크로 공유해요",
      "카탈로그에 제출해요",
      "게시해요",
      "관리자 승인을 받아요"
    ]
  },
  {
    "id": 38,
    "question": "에이전트를 우리 회사 웹사이트에 붙이려면 무엇을 복사해 붙여 넣나요?",
    "choices": [
      "공유 링크",
      "Agents SDK",
      "카탈로그 제출",
      "임베드 코드"
    ]
  },
  {
    "id": 39,
    "question": "열려 있는 표 위에서 바로 일하고 새 시트까지 만들어 주는 것은 무엇인가요?",
    "choices": [
      "Excel 안의 Copilot",
      "Copilot 앱",
      "Copilot 코드",
      "Planner Agent"
    ]
  },
  {
    "id": 40,
    "question": "기술(스킬)은 무엇인가요?",
    "choices": [
      "일을 맡아 하는 AI 에이전트",
      "일하는 방법을 적어 둔 것",
      "회사의 에이전트 목록",
      "보안 규칙 묶음"
    ]
  },
  {
    "id": 41,
    "question": "모델에서 ‘자동’을 고르면 Copilot 은 무엇을 해 주나요?",
    "choices": [
      "항상 가장 빠른 모델만 써요",
      "GPT 만 써요",
      "일에 알맞은 모델을 골라요",
      "작업 수준을 올려요"
    ]
  },
  {
    "id": 42,
    "question": "Cowork 는 점수 확정이나 회의 초대처럼 영향이 큰 동작을 하기 전에 무엇을 하나요?",
    "choices": [
      "관리자에게 승인을 요청해요",
      "바로 실행하고 알려 줘요",
      "예약해 두었다가 나중에 해요",
      "나에게 먼저 물어봐요"
    ]
  },
  {
    "id": 43,
    "question": "Cowork 의 작업 수준을 높이면 어떻게 되나요?",
    "choices": [
      "더 빠르고 가벼워져요",
      "더 꼼꼼하지만 느려요",
      "항상 정확해져요",
      "모델이 자동으로 바뀌어요"
    ]
  },
  {
    "id": 44,
    "question": "메일 읽기, 채점, 파일 만들기, 일정 잡기를 한 번의 요청으로 맡길 수 있는 것은 무엇인가요?",
    "choices": [
      "Cowork",
      "채팅",
      "Excel 안의 Copilot",
      "Planner Agent"
    ]
  },
  {
    "id": 45,
    "question": "에이전트의 ‘편집할 수 있음’ 권한은 누구에게만 주는 것이 좋나요?",
    "choices": [
      "신입 직원",
      "링크를 받은 모든 사람",
      "함께 만드는 동료",
      "회사의 모든 사람"
    ]
  },
  {
    "id": 46,
    "question": "관리자가 검토한 뒤 회사 목록에 에이전트를 올려 주는 방법은 무엇인가요?",
    "choices": [
      "링크로 공유",
      "임베드 코드",
      "작업 영역에 초대",
      "카탈로그 제출"
    ]
  },
  {
    "id": 47,
    "question": "에이전트가 회사 문서를 바탕으로 답하게 하려면 무엇을 붙이나요?",
    "choices": [
      "자료(문서·사이트)",
      "기술",
      "권한",
      "카탈로그 제출"
    ]
  },
  {
    "id": 48,
    "question": "채팅은 어떤 일에 알맞나요?",
    "choices": [
      "되풀이되는 일",
      "한 번에 끝나는 일",
      "단계를 밟는 긴 일",
      "에이전트를 관리하는 일"
    ]
  },
  {
    "id": 49,
    "question": "문서를 계속 지켜보게 예약해 두면, 문서가 바뀔 때 Cowork 는 무엇을 하나요?",
    "choices": [
      "문서를 대신 고쳐요",
      "메일로 바로 보내요",
      "달라진 점을 요약해 알려요",
      "새 문서로 덮어써요"
    ]
  },
  {
    "id": 50,
    "question": "Cowork 의 대화와 작업 결과를 한곳에 모아 두는 기능은 무엇인가요?",
    "choices": [
      "프로젝트",
      "레지스트리",
      "카탈로그",
      "Pages"
    ]
  },
  {
    "id": 51,
    "question": "회사 안에서 쓰이는 모든 에이전트를 모아 둔 목록은 무엇인가요?",
    "choices": [
      "요청",
      "레지스트리",
      "지도",
      "스토어"
    ]
  },
  {
    "id": 52,
    "question": "Agent 365 의 ‘보안 정책 템플릿’ 은 무엇인가요?",
    "choices": [
      "승인 기다리는 에이전트",
      "에이전트 연결 지도",
      "회사의 에이전트 목록",
      "보안 규칙을 묶은 틀"
    ]
  },
  {
    "id": 53,
    "question": "에이전트를 차단하면 이미 설치한 사람의 에이전트는 어떻게 되나요?",
    "choices": [
      "그대로 계속 써요",
      "새로 설치만 막혀요",
      "함께 제거돼요",
      "스토어에서만 숨겨져요"
    ]
  },
  {
    "id": 54,
    "question": "해야 할 일을 카드로 만들어 담당자·마감일과 함께 모아 보는 앱은 무엇인가요?",
    "choices": [
      "Planner",
      "Outlook",
      "Word",
      "Teams"
    ]
  },
  {
    "id": 55,
    "question": "Copilot 이 답을 만들 때 읽은 자료의 목록을 보여 주는 창은 무엇인가요?",
    "choices": [
      "플러그 인 화면",
      "승인 카드",
      "계획 초안 카드",
      "출처 창"
    ]
  },
  {
    "id": 56,
    "question": "Copilot 안에서 계획 초안을 만들고 작업을 더하거나 고쳐 주는 도우미는 무엇인가요?",
    "choices": [
      "Planner Plugin",
      "Planner Agent",
      "Agent Builder",
      "Copilot Studio"
    ]
  },
  {
    "id": 57,
    "question": "Planner 에서 작업 카드를 종류별로 묶어 두는 칸은 무엇인가요?",
    "choices": [
      "그룹",
      "보드",
      "버킷",
      "포커스 지정"
    ]
  },
  {
    "id": 58,
    "question": "할 일 목록에 오르지 못하고 지나간 일을 찾아 주는 기능은 무엇인가요?",
    "choices": [
      "작업 따라잡기",
      "상태 보고서",
      "비공개 작업",
      "되풀이 작업"
    ]
  },
  {
    "id": 59,
    "question": "Cowork 가 Planner 의 일을 읽고 고치려면 무엇이 연결돼 있어야 하나요?",
    "choices": [
      "Planner Agent",
      "Teams 채널",
      "보안 정책 템플릿",
      "Planner Plugin"
    ]
  },
  {
    "id": 60,
    "question": "Cowork 가 만든 현황판(대시보드)은 어떤 파일인가요?",
    "choices": [
      "Word 문서",
      "웹 페이지(HTML) 파일",
      "PowerPoint 발표 자료",
      "Excel 표"
    ]
  }
];
