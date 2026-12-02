"use strict";

/*
  Folio의 흐름
  1. 화면에서 키와 지문, 또는 사진을 모읍니다.
  2. 분석 종류를 고르고 제출하면 그 기능의 지시문과 지문을 API로 보냅니다.
  3. JSON으로 돌아온 결과를 오른쪽 칸에 그립니다.
  키는 소스코드에 적지 않습니다.
*/

var STORAGE_KEY = "folio-settings-v1";
var SESSION_KEY = "folio-session-v1";
var USERS_KEY = "folio-users-v1";
var DEFAULT_BASE = "https://api.openai.com/v1";
var CIRCLED = ["①", "②", "③", "④", "⑤"];

var SAMPLE_PASSAGE = [
  "Although literary critics often treat a novel's opening paragraph as a mere threshold, it frequently performs the more demanding work of training the reader in how to look. A single concrete image — a cracked window, a clock that has stopped, a letter left unopened — can establish not only the scene but the moral weather of the book. Readers who rush past these details in search of plot miss the writer's quiet instructions.",
  "This is why close reading begins before interpretation. To notice a repeated verb, a shift in tense, or an unexpected pronoun is already to enter the writer's design. What appears to be description is, in many cases, an argument about attention itself: the claim that meaning gathers slowly, and that patience is a form of understanding."
].join("\n\n");

var PRESETS = {
  openai: [
    ["gpt-4.1-mini", "gpt-4.1-mini · 추천, 이미지 가능"],
    ["gpt-4o-mini", "gpt-4o-mini · 저렴"],
    ["gpt-4.1", "gpt-4.1 · 더 정교한 해설"],
    ["gpt-4o", "gpt-4o"],
    ["custom", "직접 입력"]
  ],
  gemini: [
    ["gemini-3.8-flash", "gemini-3.8-flash · 추천"],
    ["gemini-3.5-flash", "gemini-3.5-flash"],
    ["gemini-2.5-flash", "gemini-2.5-flash"],
    ["custom", "직접 입력"]
  ]
};

var TASKS = {
  translate: {
    kicker: "01  DIRECT READING",
    title: "직독직해",
    loading: "문장마다 직독직해를 나누고 있습니다.",
    instruction: [
      "영어 지문을 골드 스탠다드 수준의 직독직해 JSON으로만 답하세요. 문장 끝 경계는 //, 문장 내부 의미 단위(주어부, 서술부/동사구, 목적어/보어, 전치사구, to부정사구, 분사구문, 관계절, 병렬·도치·생략 구문, 괄호 내 나열 요소)는 공백 포함 슬래시(/)로 구분된 구조를 따릅니다.",
      "단어 단위 기계 직역(word-by-word)과 임의 생략(omission)을 절대 금지하며, 문장 전체 맥락을 반영한 자연스러운 직독직해 표현을 모든 신규 지문에 일관되게 적용하십시오.",
      "1. 각 문장의 학술·시사·문학적 어조를 살려 자연스러운 한국어 전체 통번역(fullKor)을 먼저 완성하십시오.",
      "2. 입력된 engChunks 배열의 순서와 개수를 절대 변경·병합·누락하지 말고, 각 인덱스(i)의 engChunks[i]와 korChunks[i]가 의미 단위로 정확히 1:1 매칭되도록 배분하십시오.",
      "3. 전수 의미 보존(Zero-Omission): 명사구·동사구·전치사구·도치/생략 구문(and with them / new ...), 목적 to부정사구(in order to develop / ... / into ...), 괄호 내 세부 나열 항목((travel, accommodation, retail) -> (여행, 숙박, 소매업))을 단 하나도 빠뜨리거나 축약하지 마십시오.",
      "4. 관용구·구동사·분사구문(in order to V -> ~하기 위해, coupled with -> ~와 맞물려, high-profile -> 주목도 높은, inbound -> 해외 유입)은 단어별 직역('순서에서', '높은 프로필', '짝지어진' 등)을 금지하고 문맥에 맞는 자연스러운 표현으로 번역하십시오.",
      "5. 모든 문장에서 engChunks.length === korChunks.length를 엄격히 만족해야 하며, 빈 문자열(\"\"), 조사 한 글자('를', '의', '외' 등), 특수기호('&', '/', '//') 단독, 미번역 영어 구문을 절대 남기지 마십시오.",
      "6. JSON 배열 원소 문자열 내부에는 구분자 / 나 // 를 넣지 않습니다(구분자는 UI가 배열 경계와 문장 끝에 렌더링합니다).",
      "규칙 문장 분할: 마침표, 물음표, 느낌표에서만 문장을 나눕니다. 큰따옴표 안의 온점, 약어(Mr., Mrs., Dr., U.S. 등)의 온점은 문장을 나누지 않습니다. 인용문 뒤 화자 태그(she said.)는 같은 문장으로 둡니다.",
      "JSON 형식 및 골드 스탠다드 Few-Shot 예시:",
      '{"sentences":[{"fullKor":"컬처테인먼트의 경제적 이득은 정치인들과 정책 입안자들 모두에게 그것을 매력적인 요소로 만든다.","engChunks":["The economic benefit","of culturtainment","makes it attractive","to politicians","and policy makers alike."],"korChunks":["경제적 이득은","컬처테인먼트가 창출하는","그것을 매력적인 요소로 만든다","정치인들에게","그리고 정책 입안자들 모두에게도 마찬가지로."]},{"fullKor":"새로운 문화 공간들이 빠르게 확장되었고, 그와 함께 기념 행사들과 추모·기념 의식들을 더 크고 세간의 이목을 끄는 대형 행사들로 발전시키기 위해 새로운 컬처테인먼트 경험들이 등장해 왔다.","engChunks":["New venues have expanded rapidly,","and with them","new culturtainment experiences","have emerged","in order to develop","celebrations and commemorations","into larger and more high-profile events."],"korChunks":["새로운 문화 공간들이 빠르게 확장되었고,","그와 함께","새로운 컬처테인먼트 경험들이","등장해 왔다","발전시키기 위해","기념 행사들과 추모·기념 의식들을","더 크고 세간의 이목을 끄는 대형 행사들로."]},{"fullKor":"주목도 높은 대형 행사들과 맞물린 해외 유입 방문객 수의 잠재적 증가는 지역 경제 전반에 걸쳐 관련 산업 부문들(여행, 숙박, 소매업)을 활성화할 수 있다.","engChunks":["A potential increase","in inbound visitor numbers","coupled with high-profile events","can boost related sectors","(travel, accommodation, retail)","across the local economy."],"korChunks":["잠재적인 증가는","해외 유입 방문객 수에서의","주목도 높은 대형 행사들과 맞물려","관련 산업 부문들을 활성화할 수 있다","(여행, 숙박, 소매업)","지역 경제 전반에 걸쳐."]}]}'
    ].join("\n")
  },
  summary: {
    kicker: "02  SUMMARY",
    title: "핵심 요약",
    loading: "중심 생각과 근거를 추리고 있습니다.",
    instruction: [
      "영어 지문 전체를 핵심 요약으로 압축하세요. 문장을 하나씩 나열하지 말고, 전체의 주제와 중심 주장을 하나의 응축된 문장으로 추상화합니다.",
      "생성되는 핵심 요약(Core Summary) 데이터는 다중 문장(Multi-sentence)이나 불릿 포인트 형태를 엄격히 금지하며, 반드시 하나의 완결된 단문(Single Sentence ending with a period '.')으로만 구성되어야 합니다.",
      "summary와 gist는 그 단문과 같은 값입니다. 두 번째 문장, 줄바꿈, 불릿, 번호 목록은 넣지 않습니다. summary 안에는 마침표가 맨 끝에 하나만 있습니다.",
      "JSON 형식:",
      '{"transcript":"","title":"짧은 한국어 제목","gist":"지문 전체의 주제와 중심 주장을 담은 한 문장.","summary":"지문 전체의 주제와 중심 주장을 담은 한 문장.","points":[{"en":"지문 속 짧은 영어 근거","ko":"그 근거의 의미"}],"main_idea_en":"The passage develops one central claim."}',
      "points는 3개로 합니다. main_idea_en은 원문을 복사하지 않은 영어 한 문장입니다."
    ].join("\n")
  },
  annotate: {
    kicker: "03  SYNTAX AND LEXIS",
    title: "구문 / 어휘 해설",
    loading: "독해에 걸리는 구문과 어휘를 고르고 있습니다.",
    instruction: [
      "영어영문학과 학생이 막히기 쉬운 구문과 어휘를 해설하세요.",
      "JSON 형식:",
      '{"transcript":"","structures":[{"excerpt":"지문에서 그대로 인용한 구문","label":"문법 용어","explanation":"이 구문이 문장에서 하는 일의 한국어 설명","paraphrase":"더 단순한 영어"}],"vocabulary":[{"word":"표제어","pos":"품사","meaning":"이 문맥의 한국어 뜻","context":"이 지문에서 중요한 이유"}]}',
      "structures는 4개 안팎, vocabulary는 6개 안팎입니다. the, a, is 같은 기능어는 제외합니다.",
      "문법 용어의 예: 양보의 부사절, 관계절, 분사구문, 동격의 that, 가주어-진주어, to부정사 주어, 병렬 구조."
    ].join("\n")
  },
  transform: {
    kicker: "04  ITEM WRITING",
    title: "변형 문제",
    loading: "수능·모의고사 표준 빈칸 추론 · 순서 배열 · 주제문 찾기 3종 세트와 본문 근거 해설을 작성하고 있습니다.",
    instruction: [
      "지문 내용만으로 대한민국 대학수학능력시험(CSAT) 및 전국연합학력평가(모의고사) 표준 형식의 영어 변형 문제 **3종 고유 유형 세트**를 출제하세요.",
      "[유형 중복 금지 규칙]: 동일 유형(questionType)을 절대 중복 출제하지 말고, 반드시 ① blank(빈칸 추론 1문항), ② ordering(글의 순서 배열 1문항), ③ topic_sentence(주제문 찾기 1문항) 총 3문항을 중복 없이 1문항씩 출제하세요.",
      "[고난도 빈칸 추론 규칙]: The ________ benefit처럼 단일 단어 삽입이나 원문 단어 단순 재배열을 절대 금지합니다. 지문의 핵심 논지·인과·대조·추상적 함의가 담긴 핵심 명사구/동사구/절 구간(최소 3단어 이상)을 ________ 로 빈칸 처리하고, 5개 보기는 모두 품사·시제·수 일치가 통일된 구/절 단위의 그럴듯한 오답(Plausible Distractors)으로 구성하세요.",
      "[본문 기반 심층 해설(Extractive Evidence Grounding) 강제 규칙]:",
      "- '앞 문장들이 전개한 논리적 흐름을 종합할 때', '나머지 선지들은 논리 방향을 반대로 뒤집거나' 같은 추상적·범용적 템플릿 문구를 절대 사용하지 마십시오.",
      "- 각 문항의 explanation 객체는 반드시 ① passageClues(입력 지문에서 글자 하나 바꾸지 않고 직접 인용한 영어 원문 quote + 한국어 해석 translation + 문맥적 역할 analysis 1~2개 이상), ② stepByStepReasoning(인용 단서와 정답을 구체적으로 연결하는 2~4단계 논리 해설), ③ distractorAnalysis(1번~5번 모든 선지에 대한 한국어 해석 choiceTranslation, 판정 태그 verdictTag, 본문 근거 기반의 1:1 정오답 이유 reason)으로 구조화하여 작성하십시오.",
      "JSON 형식:",
      '{"transcript":"","gradeLevel":"G3","gradeLabel":"고3 · 수능 실전","blank":{"questionType":"blank","instruction":"[G3 빈칸 추론] 다음 빈칸에 들어갈 말로 가장 적절한 것을 고르시오.","passage":"핵심 명사구/절/논리적 결론 구간 한 곳만 ________ 처리한 지문","options":["구/절 선지 1","구/절 선지 2","구/절 선지 3","구/절 선지 4","구/절 선지 5"],"answer":3,"clue":"핵심 단서 요약","explanation":{"passageClues":[{"quote":"원문 그대로 인용한 영어 근거 구절","translation":"인용 구절의 한국어 해석","analysis":"해당 구절의 인과·대조·재진술 역할 분석"}],"stepByStepReasoning":["1단계: ...","2단계: ..."],"distractorAnalysis":[{"choiceNumber":1,"choiceTranslation":"선지 1 해석","isCorrect":false,"verdictTag":"본문 미언급","reason":"본문 내용과 어긋나는 구체적 근거"},{"choiceNumber":2,"choiceTranslation":"선지 2 해석","isCorrect":false,"verdictTag":"인과 역전","reason":"..."},{"choiceNumber":3,"choiceTranslation":"선지 3 해석","isCorrect":true,"verdictTag":"정답","reason":"..."},{"choiceNumber":4,"choiceTranslation":"선지 4 해석","isCorrect":false,"verdictTag":"범위 이탈","reason":"..."},{"choiceNumber":5,"choiceTranslation":"선지 5 해석","isCorrect":false,"verdictTag":"논리 왜곡","reason":"..."}]}},"ordering":{"questionType":"ordering","instruction":"[G3 순서 배열] 주어진 글 다음에 이어질 글의 순서로 가장 적절한 것을 고르시오.","intro":"도입 단락/문장","sentences":[{"label":"A","text":"단락 A"},{"label":"B","text":"단락 B"},{"label":"C","text":"단락 C"}],"options":["(A)-(C)-(B)","(B)-(A)-(C)","(B)-(C)-(A)","(C)-(A)-(B)","(C)-(B)-(A)"],"answer":2,"clue":"연결어·지시어 고리 요약","explanation":{"passageClues":[{"quote":"원문 그대로 인용한 연결 단서 구절","translation":"한국어 해석","analysis":"지시어·연결어 기능 분석"}],"stepByStepReasoning":["1단계: ...","2단계: ..."],"distractorAnalysis":[{"choiceNumber":1,"choiceTranslation":"(A)-(C)-(B) 흐름 요약","isCorrect":false,"verdictTag":"연결 고리 단절","reason":"..."},{"choiceNumber":2,"choiceTranslation":"(B)-(A)-(C) 흐름 요약","isCorrect":true,"verdictTag":"정답","reason":"..."},{"choiceNumber":3,"choiceTranslation":"...","isCorrect":false,"verdictTag":"순서 오류","reason":"..."},{"choiceNumber":4,"choiceTranslation":"...","isCorrect":false,"verdictTag":"지시어 불일치","reason":"..."},{"choiceNumber":5,"choiceTranslation":"...","isCorrect":false,"verdictTag":"인과 단절","reason":"..."}]}},"topic_sentence":{"questionType":"topic_sentence","instruction":"[G3 주제문 찾기] 다음 글의 핵심 주장을 가장 잘 나타내는 주제문(Topic Sentence)으로 가장 적절한 것을 고르시오.","passage":"지문 원문 전체","logicStructure":"현상 제시 → 원인/효과 분석 → 핵심 결론","options":["완결된 영어 주제문 선지 1","완결된 영어 주제문 선지 2","완결된 영어 주제문 선지 3","완결된 영어 주제문 선지 4","완결된 영어 주제문 선지 5"],"answer":4,"clue":"주제문 핵심 근거 요약","explanation":{"passageClues":[{"quote":"원문 그대로 인용한 핵심 주장 구절","translation":"한국어 해석","analysis":"전체 주제와의 연결 분석"}],"stepByStepReasoning":["1단계: ...","2단계: ..."],"distractorAnalysis":[{"choiceNumber":1,"choiceTranslation":"선지 1 해석","isCorrect":false,"verdictTag":"지엽적 세부","reason":"..."},{"choiceNumber":2,"choiceTranslation":"선지 2 해석","isCorrect":false,"verdictTag":"범위 이탈","reason":"..."},{"choiceNumber":3,"choiceTranslation":"선지 3 해석","isCorrect":false,"verdictTag":"인과 역전","reason":"..."},{"choiceNumber":4,"choiceTranslation":"선지 4 해석","isCorrect":true,"verdictTag":"정답","reason":"..."},{"choiceNumber":5,"choiceTranslation":"선지 5 해석","isCorrect":false,"verdictTag":"본문 미언급","reason":"..."}]}}}',
      "answer는 1부터 5까지의 정수(①~⑤)이고, 그 번호의 보기가 실제로 정답이어야 합니다.",
      "ordering.sentences는 정답 순서(A-B-C)가 아니라 반드시 순서를 섞은 A, B, C 단락 블록이며, 정답 배열은 options와 answer로만 표현합니다."
    ].join("\n")
  }
};

var GRADE_LEVELS = {
  G1: {
    code: "G1",
    badge: "고1 · 학평 기초",
    shortLabel: "고1 학평",
    desc: "핵심 논지 파악 중심으로 비교적 직관적인 구문과 명확한 문맥 단서 기반의 문항·선지(①~⑤)를 구성합니다.",
    promptSpec: [
      "[출제 난이도 기준: 고1 전국연합학력평가 (G1)]",
      "- 핵심 논지 파악 중심으로 문항을 설계하고, 비교적 직관적인 구문(기본 관계절, 부사절, to부정사구)과 고1 필수 어휘를 사용하여 빈칸 및 선지를 패러프레이징(Paraphrasing)하십시오.",
      "- 명확한 문맥 단서(핵심어 반복, 직관적 인과 관계)를 기반으로 정답을 도출할 수 있도록 구성하고, 오답 선지(①~⑤)는 지문 주제와 반대되거나 무관한 진술로 명확히 구분되게 설계하십시오."
    ].join("\n")
  },
  G2: {
    code: "G2",
    badge: "고2 · 학평 심화",
    shortLabel: "고2 학평",
    desc: "복합문·분사구문·추상 어휘 비중을 높이고, 지문 내 논리적 대조/인과 단서를 활용한 중상 난이도 선지(①~⑤)를 구성합니다.",
    promptSpec: [
      "[출제 난이도 기준: 고2 전국연합학력평가 (G2)]",
      "- 복합문, 분사구문, 관계대명사절, 추상 어휘 비중을 확대하고, 원문 핵심 표현을 상위 개념의 학술 어휘로 치환(Paraphrasing)하여 빈칸 및 선지를 구성하십시오.",
      "- 지문 내 논리적 대조(however, whereas, instead) 및 인과(therefore, consequently) 단서를 활용해야 풀리도록 설계하고, 오답 선지(①~⑤)는 지문 어휘를 일부 차용하되 인과 방향이나 주체-대상을 비튼 중상 난이도 매력적 오답으로 구성하십시오."
    ].join("\n")
  },
  G3: {
    code: "G3",
    badge: "고3 · 수능 실전",
    shortLabel: "고3 수능·모의",
    desc: "고난도 추상 개념과 접속부사·지시어·문맥 단서 기반의 정교한 논리 추론 및 매력적 오답 선지(①~⑤)를 설계합니다.",
    promptSpec: [
      "[출제 난이도 기준: 고3 대학수학능력시험·평가원 모의평가 (G3 수능 실전)]",
      "- 고난도 추상 개념, 명사구 압축(Nominalization), 복합 관계절·분사구문 등 정교한 학술 구문을 활용하고, 원문 표현을 그대로 복사하지 않고 함축적·추상적 구문으로 재진술(Re-statement)하여 빈칸과 선지를 설계하십시오.",
      "- 접속부사, 지시어(this, such, these), 대명사, 정관사(the) 등 미세한 응집성(Coherence) 단서 기반의 정교한 논리 추론을 요구하도록 설계하십시오.",
      "- 오답 선지(①~⑤)는 지문 핵심 키워드를 교묘히 포함하면서 부분적 사실 왜곡, 과도한 일반화, 양극단 논리 전도(Polarity Inversion)를 활용한 최고 난도의 매력적 오답(Distractor)으로 설계하십시오."
    ].join("\n")
  }
};

var TRANSFORM_QUESTION_TYPES = ["blank", "ordering", "topic_sentence"];

var EXPLANATION_SCHEMA = {
  type: "object",
  properties: {
    passageClues: {
      type: "array",
      items: {
        type: "object",
        properties: {
          quote: { type: "string" },
          translation: { type: "string" },
          analysis: { type: "string" }
        },
        required: ["quote", "translation", "analysis"]
      }
    },
    stepByStepReasoning: {
      type: "array",
      items: { type: "string" }
    },
    distractorAnalysis: {
      type: "array",
      items: {
        type: "object",
        properties: {
          choiceNumber: { type: "integer" },
          choiceTranslation: { type: "string" },
          isCorrect: { type: "boolean" },
          verdictTag: { type: "string" },
          reason: { type: "string" }
        },
        required: ["choiceNumber", "choiceTranslation", "isCorrect", "verdictTag", "reason"]
      }
    }
  },
  required: ["passageClues", "stepByStepReasoning", "distractorAnalysis"]
};

var TRANSFORM_SCHEMA = {
  type: "object",
  properties: {
    transcript: { type: "string" },
    gradeLevel: { type: "string" },
    gradeLabel: { type: "string" },
    blank: {
      type: "object",
      properties: {
        questionType: { type: "string" },
        instruction: { type: "string" },
        passage: { type: "string" },
        options: { type: "array", items: { type: "string" } },
        answer: { type: "integer" },
        clue: { type: "string" },
        explanation: EXPLANATION_SCHEMA
      },
      required: ["questionType", "instruction", "passage", "options", "answer", "clue", "explanation"]
    },
    ordering: {
      type: "object",
      properties: {
        questionType: { type: "string" },
        instruction: { type: "string" },
        intro: { type: "string" },
        sentences: {
          type: "array",
          items: {
            type: "object",
            properties: {
              label: { type: "string" },
              text: { type: "string" }
            },
            required: ["label", "text"]
          }
        },
        options: { type: "array", items: { type: "string" } },
        answer: { type: "integer" },
        clue: { type: "string" },
        explanation: EXPLANATION_SCHEMA
      },
      required: ["questionType", "instruction", "intro", "sentences", "options", "answer", "clue", "explanation"]
    },
    topic_sentence: {
      type: "object",
      properties: {
        questionType: { type: "string" },
        instruction: { type: "string" },
        passage: { type: "string" },
        logicStructure: { type: "string" },
        options: { type: "array", items: { type: "string" } },
        answer: { type: "integer" },
        clue: { type: "string" },
        explanation: EXPLANATION_SCHEMA
      },
      required: ["questionType", "instruction", "passage", "logicStructure", "options", "answer", "clue", "explanation"]
    }
  },
  required: ["gradeLevel", "gradeLabel", "blank", "ordering", "topic_sentence"]
};

function buildTransformSystemPrompt(gradeCode) {
  var profile = GRADE_LEVELS[gradeCode] || GRADE_LEVELS.G3;
  var minWords = profile.code === "G1" ? "3~6단어" : profile.code === "G2" ? "4~8단어" : "5~10단어";
  return [
    "당신은 대한민국 대학수학능력시험(CSAT) 및 전국연합학력평가(모의고사) 영어 영역 출제위원이자 자기주도학습 심층 해설 집필자입니다.",
    "학생이 제공한 영어 지문을 분석하여 [" + profile.badge + "] 기준에 맞춘 **3종 고유 유형 세트(중복 없음)**를 JSON 객체로만 출제하십시오:",
    "① blank (고난도 빈칸 추론 1문항), ② ordering (글의 순서 배열 1문항), ③ topic_sentence (주제문 찾기 1문항).",
    "동일 유형(questionType)을 중복 생성하는 것을 엄격히 금지합니다.",
    profile.promptSpec,
    "[고난도 빈칸 추론 제약]: 단일 단어 삽입(예: The ________ benefit)이나 원문 단어 단순 재배열을 엄격히 금지합니다. 지문의 핵심 논지·인과·대조·추상적 함의 구간(" + minWords + " 이상의 핵심 명사구/동사구/절) 한 곳만 ________ 로 표시하고, 5개 선지는 모두 품사·시제·수 일치가 통일된 구/절 단위의 그럴듯한 오답(Plausible Distractors)으로 구성하십시오.",
    "[순서 배열 제약]: ordering.sentences는 (A), (B), (C) 3개 단락 블록이며 반드시 원래 순서를 섞어서 배치하고 options 5개 중 정답 번호(1~5)를 answer에 넣으십시오.",
    "[주제문 찾기 제약]: topic_sentence는 지문 전체의 핵심 주장과 중심 생각을 포괄하는 완결된 영어 주제문 선지 5개(정답 1개 + 지엽적/과잉일반화/왜곡/무관 오답 4개), 논리적 전개 구조(logicStructure)를 포함하십시오.",
    "[추상적 템플릿 해설 금지 및 본문 근거 인용 강제]: '앞 문장들이 전개한 논리적 흐름을 종합할 때', '나머지 선지들은 논리 방향을 반대로 뒤집거나' 같은 범용적 문구를 절대 금지합니다. 모든 문항의 explanation은 ① passageClues(원문 지문에서 그대로 직접 인용한 영어 구절 quote + 한국어 해석 translation + 논리적 역할 analysis 1~2개 이상, 환각 금지), ② stepByStepReasoning(2~4단계 구체적 정답 도출 논리), ③ distractorAnalysis(1~5번 모든 선지에 대한 해석 choiceTranslation + 판정 태그 verdictTag + 본문 내용 기반 1:1 정오답 근거 reason)으로 구조화하십시오."
  ].join("\n");
}

var TRANSLATE_SCHEMA = {
  type: "object",
  properties: {
    sentences: {
      type: "array",
      items: {
        type: "object",
        properties: {
          fullKor: { type: "string" },
          engChunks: { type: "array", items: { type: "string" } },
          korChunks: { type: "array", items: { type: "string" } }
        },
        required: ["fullKor", "engChunks", "korChunks"]
      }
    }
  },
  required: ["sentences"]
};

var TRANSLATE_SYSTEM_PROMPT = [
  "당신은 영어 지문의 문맥과 통사 구조를 정밀하게 분석하여 골드 스탠다드 수준의 직독직해(Chunk-based Direct Reading)를 생성하는 학술·시사 전문 번역 엔진입니다.",
  "단어 단위 기계 직역(word-by-word)과 임의 생략(omission)을 절대 금지하며, 문장 전체의 맥락을 반영한 자연스러운 직독직해 표현을 임의의 모든 영어 지문에 일관되게 적용하십시오.",
  "[1단계: 문장 종결(//) 및 의미 단위(/) 청크 분할 기준]",
  "- 문장 끝 경계는 //로, 문장 내부의 의미 단위(주어부, 서술부/동사구, 목적어/보어, 전치사구, to부정사구, 분사구문, 관계절, 병렬·도치·생략 구문, 괄호 내 나열 요소)는 공백 포함 슬래시(/)로 구분된 구조를 따릅니다.",
  "- 단, JSON 배열(engChunks, korChunks)의 각 원소 문자열 안에는 / 나 // 를 넣지 말고 순수 텍스트 청크만 담으십시오.",
  "- 입력에 문장별 고정 engChunks 배열이 주어지면 개수와 순서를 그대로 유지하고, 이미지 등 원문만 주어지면 골드 스탠다드와 동일한 입자 크기로 분할하십시오.",
  "[2단계: 전체 통번역 선행 및 전수 의미 보존(Zero-Omission) 1:1 매핑]",
  "- 먼저 문장 전체의 자연스러운 한국어 통번역(fullKor)을 완성한 뒤, engChunks[i]와 korChunks[i]가 모든 인덱스 i에서 의미 단위로 정확히 1:1 매칭되도록 작성하십시오.",
  "- 핵심 명사구·동사구·전치사구·도치/생략 구문(and with them / new ...)·목적 수식어구(in order to develop / ... / into ...)·괄호 내 나열 항목((travel, accommodation, retail) -> (여행, 숙박, 소매업))을 단 하나도 누락하거나 축약하지 마십시오.",
  "- 각 korChunks 원소는 빈 문자열(\"\"), 조사 한 글자('을','를','의','에','외' 등), 특수기호('&','/','//'), 미번역 영어 구문이 되어서는 안 됩니다.",
  "[3단계: 골드 스탠다드 Few-Shot Reference (신규 지문 일반화 기준)]",
  '- Few-Shot 1: {"fullKor":"컬처테인먼트의 경제적 이득은 정치인들과 정책 입안자들 모두에게 그것을 매력적인 요소로 만든다.","engChunks":["The economic benefit","of culturtainment","makes it attractive","to politicians","and policy makers alike."],"korChunks":["경제적 이득은","컬처테인먼트가 창출하는","그것을 매력적인 요소로 만든다","정치인들에게","그리고 정책 입안자들 모두에게도 마찬가지로."]}',
  '- Few-Shot 2 (도치·생략 & 목적 수식어구): {"fullKor":"새로운 문화 공간들이 빠르게 확장되었고, 그와 함께 기념 행사들과 추모·기념 의식들을 더 크고 세간의 이목을 끄는 대형 행사들로 발전시키기 위해 새로운 컬처테인먼트 경험들이 등장해 왔다.","engChunks":["New venues have expanded rapidly,","and with them","new culturtainment experiences","have emerged","in order to develop","celebrations and commemorations","into larger and more high-profile events."],"korChunks":["새로운 문화 공간들이 빠르게 확장되었고,","그와 함께","새로운 컬처테인먼트 경험들이","등장해 왔다","발전시키기 위해","기념 행사들과 추모·기념 의식들을","더 크고 세간의 이목을 끄는 대형 행사들로."]}',
  '- Few-Shot 3 (분사구문 & 괄호 전수 보존): {"fullKor":"주목도 높은 대형 행사들과 맞물린 해외 유입 방문객 수의 잠재적 증가는 지역 경제 전반에 걸쳐 관련 산업 부문들(여행, 숙박, 소매업)을 활성화할 수 있다.","engChunks":["A potential increase","in inbound visitor numbers","coupled with high-profile events","can boost related sectors","(travel, accommodation, retail)","across the local economy."],"korChunks":["잠재적인 증가는","해외 유입 방문객 수에서의","주목도 높은 대형 행사들과 맞물려","관련 산업 부문들을 활성화할 수 있다","(여행, 숙박, 소매업)","지역 경제 전반에 걸쳐."]}',
  '- Few-Shot 4 (범용 일반화 — 과학·인문 관계절·대조·분사구문·괄호): {"fullKor":"인지적 습관을 탐구하는 연구자들은 수동적인 반복이 아니라 의도적인 연습이 장기적인 역량들(주의력, 기억력, 추론 능력)을 뒷받침하는 신경 경로를 재구성한다는 점을 강조한다.","engChunks":["Researchers","who examine cognitive habits","emphasize","that deliberate practice,","rather than passive repetition,","reshapes neural pathways","supporting long-term skills (attention, memory, reasoning)."],"korChunks":["연구자들은","인지적 습관을 탐구하는","강조한다","의도적인 연습이","수동적인 반복이 아니라","신경 경로를 재구성한다는 점을","장기적인 역량들(주의력, 기억력, 추론 능력)을 뒷받침하는."]}',
  "[4단계: JSON 스키마 엄수]",
  "- 응답은 {\"sentences\":[{\"fullKor\":\"...\",\"engChunks\":[\"...\"],\"korChunks\":[\"...\"]}]} 형식의 JSON만 반환하며, 모든 문장에서 engChunks.length === korChunks.length이고 빈 문자열이 없어야 합니다."
].join("\n");

var SUMMARY_SYSTEM_PROMPT = [
  "당신은 영어 지문 전체를 한국어 한 문장으로 압축하는 핵심 요약 엔진입니다.",
  "개별 문장을 순서대로 옮기거나 나열하지 마십시오. 지문 전체의 주제와 중심 주장만 내부적으로 파악한 뒤, 그 둘을 하나의 응축된 문장으로 추상화하십시오.",
  "생성되는 핵심 요약(Core Summary) 데이터는 다중 문장(Multi-sentence)이나 불릿 포인트 형태를 엄격히 금지하며, 반드시 하나의 완결된 단문(Single Sentence ending with a period '.')으로만 구성되어야 합니다.",
  "summary와 gist는 그 단문과 같은 값이어야 합니다.",
  "JSON 객체만 반환하고, summary 값 안에는 마침표가 맨 끝에 하나만 있어야 합니다."
].join(" ");

var SYSTEM_PROMPT = [
  "당신은 한국 대학교 영어영문학 수업의 독해 조교입니다.",
  "학생이 제공한 영어 지문만 근거로 답합니다. 지문에 없는 문장을 인용하지 않습니다.",
  "해설은 한국어로 쓰고, 인용문과 문제 보기는 영어로 둡니다.",
  "출력은 하나의 JSON 객체뿐입니다. 코드펜스나 서론을 붙이지 않습니다.",
  "이미지가 있고 입력 텍스트가 비어 있으면 이미지의 영어 지문을 먼저 읽어 transcript에 넣습니다.",
  "입력 텍스트가 있으면 그 텍스트만 분석하고 transcript는 빈 문자열로 둡니다.",
  "지문이 영어가 아니거나 너무 짧으면 내용 배열을 비우고 error 필드에 한국어로 이유를 적습니다.",
  "직독직해는 문장 전체의 직독직해 완성본을 먼저 만든 뒤, 그 문장을 영어 청크 개수에 맞게 나눕니다.",
  "단어별 기계적 직역은 금지합니다. 한국어 청크 배열의 길이는 영어 청크 배열과 같아야 합니다."
].join(" ");

var els = {
  passage: document.getElementById("passage"),
  passageCount: document.getElementById("passage-count"),
  lengthWarn: document.getElementById("length-warn"),
  loadSample: document.getElementById("load-sample"),
  clearPassage: document.getElementById("clear-passage"),
  dropzone: document.getElementById("dropzone"),
  file: document.getElementById("file"),
  camera: document.getElementById("camera"),
  cameraFallback: document.getElementById("camera-fallback"),
  showFile: document.getElementById("show-file"),
  showLive: document.getElementById("show-live"),
  filePane: document.getElementById("file-pane"),
  livePane: document.getElementById("live-pane"),
  liveVideo: document.getElementById("live-video"),
  startCamera: document.getElementById("start-camera"),
  flipCamera: document.getElementById("flip-camera"),
  capturePhoto: document.getElementById("capture-photo"),
  stopCamera: document.getElementById("stop-camera"),
  captureCanvas: document.getElementById("capture-canvas"),
  submit: document.getElementById("submit-analysis"),
  dropEmpty: document.getElementById("drop-empty"),
  preview: document.getElementById("preview"),
  removeImage: document.getElementById("remove-image"),
  imageName: document.getElementById("image-name"),
  imageMessage: document.getElementById("image-message"),
  ocrStatus: document.getElementById("ocr-status"),
  ocrStatusText: document.getElementById("ocr-status-text"),
  ocrProgressTrack: document.getElementById("ocr-progress-track"),
  ocrProgressBar: document.getElementById("ocr-progress-bar"),
  vocabNotes: document.getElementById("vocab-notes"),
  sourceNote: document.getElementById("source-note"),
  taskGrid: document.getElementById("task-grid"),
  gradeBox: document.getElementById("grade-level-box"),
  gradeSelector: document.getElementById("grade-selector"),
  gradeBadge: document.getElementById("grade-badge"),
  gradeDesc: document.getElementById("grade-desc"),
  analysisTools: document.getElementById("analysis-tools"),
  resultPanel: document.getElementById("result-panel"),
  submitHint: document.getElementById("submit-hint"),
  inputMessage: document.getElementById("input-message"),
  resultKicker: document.getElementById("result-kicker"),
  resultTitle: document.getElementById("result-title"),
  resultBody: document.getElementById("result-body"),
  resultMeta: document.getElementById("result-meta"),
  copyResult: document.getElementById("copy-result"),
  clearResult: document.getElementById("clear-result"),
  savedKeyStatus: document.getElementById("saved-key-status"),
  dialog: document.getElementById("settings"),
  form: document.getElementById("settings-form"),
  closeSettings: document.getElementById("close-settings"),
  apiKey: document.getElementById("api-key"),
  toggleKey: document.getElementById("toggle-key"),
  keyHint: document.getElementById("key-hint"),
  keyLink: document.getElementById("key-link"),
  modelPreset: document.getElementById("model-preset"),
  customModelWrap: document.getElementById("custom-model-wrap"),
  customModel: document.getElementById("custom-model"),
  baseUrlWrap: document.getElementById("base-url-wrap"),
  baseUrl: document.getElementById("base-url"),
  formError: document.getElementById("form-error"),
  testStatus: document.getElementById("test-status"),
  testConnection: document.getElementById("test-connection"),
  clearKey: document.getElementById("clear-key"),
  emptyTemplate: document.getElementById("empty-template"),
  authScreen: document.getElementById("auth-screen"),
  appScreen: document.getElementById("app-screen"),
  authForm: document.getElementById("auth-form"),
  authEmail: document.getElementById("auth-email"),
  authPassword: document.getElementById("auth-password"),
  authMessage: document.getElementById("auth-message"),
  authSubmit: document.getElementById("auth-submit"),
  authLead: document.getElementById("auth-lead"),
  showLogin: document.getElementById("show-login"),
  showSignup: document.getElementById("show-signup"),
  sessionEmail: document.getElementById("session-email"),
  logout: document.getElementById("logout"),
  adminMark: document.getElementById("admin-mark")
};

var authMode = "login";
var adminClicks = [];

var selectedTask = "translate";
var selectedGradeLevel = "G3";
var isSubmitted = false;
var cameraStream = null;
var facingMode = "environment";
var imageFile = null;
var ocrJob = 0;
var ocrListen = 0;
var ocrQueue = Promise.resolve();
var uploadGate = Promise.resolve();
var ocrWorker = null;
var ocrWorkerPromise = null;
var ocrWorkerToken = 0;
var ocrStatusFrame = 0;
var ocrStatusQueued = null;
var sourceNoteTimer = 0;
var sentenceMemo = new Map();
var slashMemo = new Map();
var chunkMemo = new Map();
var koreanMemo = new Map();
var OCR_FAIL = "이미지에서 텍스트를 추출하지 못했습니다. 아래 텍스트에 직접 입력해주세요.";
var abortController = null;
var renderToken = 0;
var requestKind = null;
var envGeminiReady = false;
var envGeminiModel = "";

function esc(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function textBlock(value) {
  return esc(value).replace(/\n/g, "<br>");
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function countWords(text) {
  var words = text.match(/[A-Za-z]+(?:['’][A-Za-z]+)?/g);
  return words ? words.length : 0;
}

function defaultModel(provider) {
  return provider === "gemini" ? "gemini-3.8-flash" : "gpt-4.1-mini";
}

function loadSettings() {
  var raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    var legacy = sessionStorage.getItem(STORAGE_KEY);
    if (!legacy) return null;
    localStorage.setItem(STORAGE_KEY, legacy);
    sessionStorage.removeItem(STORAGE_KEY);
    raw = legacy;
  }
  try {
    var parsed = JSON.parse(raw);
    if (!parsed || !parsed.apiKey) return null;
    return parsed;
  } catch (error) {
    return null;
  }
}

function normalizeKey(value) {
  return String(value || "").trim().replace(/^Bearer\s+/i, "").replace(/^["']|["']$/g, "");
}

function normalizeBaseUrl(value) {
  var raw = String(value || "").trim() || DEFAULT_BASE;
  var url;
  try {
    url = new URL(raw);
  } catch (error) {
    throw new Error("API 주소 형식이 올바르지 않습니다.");
  }
  var local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) {
    throw new Error("API 주소는 https만 사용할 수 있습니다.");
  }
  return url.toString().replace(/\/+$/, "").replace(/\/chat\/completions$/, "");
}

function selectedProvider() {
  var checked = document.querySelector('input[name="provider"]:checked');
  return checked ? checked.value : "openai";
}

function applyProviderUI(provider, model) {
  var presets = PRESETS[provider] || PRESETS.openai;
  var known = presets.some(function (item) { return item[0] === model; });
  els.modelPreset.innerHTML = presets.map(function (item) {
    return '<option value="' + esc(item[0]) + '">' + esc(item[1]) + "</option>";
  }).join("");
  els.modelPreset.value = known ? model : "custom";
  els.customModel.value = known ? "" : (model || "");
  els.customModelWrap.classList.toggle("hidden", els.modelPreset.value !== "custom");
  els.baseUrlWrap.classList.toggle("hidden", provider !== "openai");
  if (provider === "gemini") {
    els.keyHint.textContent = "Google AI Studio에서 발급한 키를 붙여 넣으세요. 브라우저에서 바로 호출하기 좋습니다.";
    els.keyLink.href = "https://aistudio.google.com/apikey";
    els.keyLink.textContent = "Google AI Studio에서 키 만들기";
  } else {
    els.keyHint.textContent = "OpenAI에서 발급한 키를 붙여 넣으세요. sk- 로 시작하는 경우가 많습니다.";
    els.keyLink.href = "https://platform.openai.com/api-keys";
    els.keyLink.textContent = "OpenAI에서 키 만들기";
  }
}

function fillSettingsForm() {
  var saved = loadSettings() || {};
  var provider = saved.provider === "gemini" ? "gemini" : "openai";
  document.querySelector('input[name="provider"][value="' + provider + '"]').checked = true;
  els.apiKey.value = saved.apiKey || "";
  els.baseUrl.value = saved.baseUrl || DEFAULT_BASE;
  applyProviderUI(provider, saved.model || defaultModel(provider));
}

function collectSettings() {
  var provider = selectedProvider();
  var model = (els.modelPreset.value === "custom" ? els.customModel.value : els.modelPreset.value).trim();
  model = model.replace(/^models\//, "");
  if (!model) throw new Error("모델 이름을 입력해 주세요.");
  var apiKey = normalizeKey(els.apiKey.value);
  if (!apiKey) throw new Error("API 키를 입력해 주세요.");
  return {
    provider: provider,
    apiKey: apiKey,
    model: model,
    baseUrl: provider === "openai" ? normalizeBaseUrl(els.baseUrl.value) : ""
  };
}

function updateKeyChip(settings) {
  if (!els.savedKeyStatus) return;
  if (envGeminiReady) {
    els.savedKeyStatus.textContent = "프로젝트의 Gemini 키가 연결되어 있습니다.";
    return;
  }
  if (!settings || !settings.apiKey) {
    els.savedKeyStatus.textContent = "이 브라우저에 저장된 키가 없습니다.";
    return;
  }
  var name = settings.provider === "gemini" ? "Gemini" : "OpenAI";
  els.savedKeyStatus.textContent = name + " 키가 이 브라우저에 저장되어 있습니다.";
}

function persistSettings(settings) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  sessionStorage.removeItem(STORAGE_KEY);
  updateKeyChip(settings);
}

function openSettings() {
  fillSettingsForm();
  els.formError.textContent = "";
  els.testStatus.textContent = "";
  if (!els.dialog.open) els.dialog.showModal();
  window.setTimeout(function () { els.apiKey.focus(); }, 0);
}

function setImageMessage(text) {
  els.imageMessage.textContent = text || "";
  els.imageMessage.classList.toggle("hidden", !text);
}

function updateSourceNote() {
  var text = els.passage.value.trim();
  var hasImage = Boolean(imageFile);
  els.sourceNote.classList.toggle("hidden", !(text.length >= 40 && hasImage));
  els.passageCount.textContent = text
    ? text.length.toLocaleString("ko-KR") + "자 · 영어 단어 약 " + countWords(text).toLocaleString("ko-KR") + "개"
    : "아직 지문이 없습니다";
  els.lengthWarn.classList.toggle("hidden", text.length < 8000);
  renderVocabNotes(els.passage.value);
}

function showImagePreview() {
  var hasImage = Boolean(imageFile);
  els.preview.classList.toggle("hidden", !hasImage);
  els.dropEmpty.classList.toggle("hidden", hasImage);
  els.removeImage.classList.toggle("hidden", !hasImage);
  els.imageName.classList.toggle("hidden", !hasImage);
  if (!hasImage) {
    els.preview.removeAttribute("src");
    els.imageName.textContent = "";
    return;
  }
  els.preview.src = imageFile.dataUrl;
  els.imageName.textContent = imageFile.name + " · 전송 전에 가로 1600px 이하로 줄였습니다.";
}

function clearImage() {
  ocrJob += 1;
  invalidatePendingWork();
  setOcrStatus("", false, false);
  imageFile = null;
  els.file.value = "";
  if (els.camera) els.camera.value = "";
  setImageMessage("");
  showImagePreview();
  updateSourceNote();
}

function setLiveControls(on) {
  els.capturePhoto.disabled = !on;
  els.stopCamera.classList.toggle("hidden", !on);
  els.flipCamera.classList.toggle("hidden", !on);
  els.startCamera.classList.toggle("hidden", on);
}

function showCameraFallback(message) {
  setImageMessage(message);
  if (els.cameraFallback) els.cameraFallback.classList.remove("hidden");
}

function cameraErrorMessage(error) {
  if (!window.isSecureContext) {
    return "실시간 카메라는 localhost 또는 https 에서만 열립니다. 파일을 더블클릭해 열었다면 로컬 서버로 접속해 주세요.";
  }
  var name = error && error.name;
  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return "카메라 권한이 거부되었습니다. 주소창의 카메라 허용을 확인하거나, 카메라 앱으로 찍어 주세요.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return "이 기기에서 카메라를 찾지 못했습니다. 파일을 올리거나 카메라 앱으로 찍어 주세요.";
  }
  if (name === "NotReadableError") {
    return "다른 앱이 카메라를 사용 중입니다. 그 앱을 닫고 다시 시도해 주세요.";
  }
  return "카메라를 켜지 못했습니다. 파일을 올리거나 카메라 앱으로 찍어 주세요.";
}

function stopCamera() {
  if (cameraStream) {
    cameraStream.getTracks().forEach(function (track) { track.stop(); });
    cameraStream = null;
  }
  if (!els.liveVideo) return;
  els.liveVideo.srcObject = null;
  els.liveVideo.dataset.on = "false";
  setLiveControls(false);
}

function openCameraStream(mode) {
  return navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      facingMode: { ideal: mode },
      width: { ideal: 1600 },
      height: { ideal: 1200 }
    }
  });
}

async function startCamera() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showCameraFallback("이 브라우저는 실시간 카메라를 지원하지 않습니다. 카메라 앱으로 찍거나 파일을 올려 주세요.");
    return;
  }
  if (!window.isSecureContext) {
    showCameraFallback("실시간 카메라는 localhost 또는 https 에서만 열립니다. 파일을 더블클릭해 열었다면 로컬 서버로 접속해 주세요.");
    return;
  }
  stopCamera();
  setImageMessage("");
  els.startCamera.disabled = true;
  try {
    try {
      cameraStream = await openCameraStream(facingMode);
    } catch (firstError) {
      var nextMode = facingMode === "environment" ? "user" : "environment";
      try {
        cameraStream = await openCameraStream(nextMode);
        facingMode = nextMode;
      } catch (secondError) {
        throw firstError;
      }
    }
    els.liveVideo.srcObject = cameraStream;
    els.liveVideo.dataset.on = "true";
    await els.liveVideo.play();
    if (els.cameraFallback) els.cameraFallback.classList.add("hidden");
    setLiveControls(true);
  } catch (error) {
    stopCamera();
    showCameraFallback(cameraErrorMessage(error));
  } finally {
    els.startCamera.disabled = false;
  }
}

function setSourceMode(mode) {
  var live = mode === "live";
  els.filePane.classList.toggle("hidden", live);
  els.livePane.classList.toggle("hidden", !live);
  els.showFile.dataset.active = live ? "false" : "true";
  els.showLive.dataset.active = live ? "true" : "false";
  els.showFile.setAttribute("aria-selected", live ? "false" : "true");
  els.showLive.setAttribute("aria-selected", live ? "true" : "false");
  if (!live) stopCamera();
}

function capturePhoto() {
  var video = els.liveVideo;
  if (!video || !video.videoWidth) {
    setImageMessage("카메라 영상이 준비된 뒤에 촬영해 주세요.");
    return;
  }
  var maxEdge = 1600;
  var scale = Math.min(1, maxEdge / Math.max(video.videoWidth, video.videoHeight));
  var canvas = els.captureCanvas;
  canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
  canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
  var ctx = canvas.getContext("2d");
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  var finish = function (blob) {
    if (!blob) {
      setImageMessage("사진을 저장하지 못했습니다. 다시 촬영해 주세요.");
      return;
    }
    var file = new File([blob], "camera-capture.jpg", { type: "image/jpeg", lastModified: Date.now() });
    acceptImage(file).then(function () {
      if (!imageFile) return;
      setSourceMode("file");
    });
  };
  if (canvas.toBlob) {
    canvas.toBlob(finish, "image/jpeg", 0.92);
    return;
  }
  var dataUrl = canvas.toDataURL("image/jpeg", 0.92);
  fetch(dataUrl).then(function (response) { return response.blob(); }).then(finish);
}

function compressImage(file) {
  return new Promise(function (resolve, reject) {
    var url = URL.createObjectURL(file);
    var img = new Image();
    img.onload = function () {
      var maxEdge = 1600;
      var scale = Math.min(1, maxEdge / Math.max(img.width, img.height));
      var canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      var ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve({
        dataUrl: canvas.toDataURL("image/jpeg", 0.86),
        mime: "image/jpeg",
        name: file.name || "passage.jpg"
      });
    };
    img.onerror = function () {
      URL.revokeObjectURL(url);
      reject(new Error("이 브라우저는 해당 사진을 열지 못합니다. JPG 또는 PNG로 저장해 다시 올려 주세요."));
    };
    img.src = url;
  });
}

async function acceptImage(file) {
  if (!file) return;
  if (!file.type || file.type.indexOf("image/") !== 0) {
    setImageMessage("이미지 파일만 올릴 수 있습니다.");
    return;
  }
  if (file.size > 12 * 1024 * 1024) {
    setImageMessage("사진이 12MB보다 큽니다. 용량을 줄여 다시 올려 주세요.");
    return;
  }
  ocrJob += 1;
  invalidatePendingWork();
  var token = renderToken;
  var releaseUpload = function () { };
  uploadGate = new Promise(function (resolve) { releaseUpload = resolve; });
  setImageMessage("");
  try {
    var nextImage = await compressImage(file);
    if (token !== renderToken) return;
    imageFile = nextImage;
    showImagePreview();
    updateSourceNote();
    readImageText(imageFile);
  } catch (error) {
    if (token !== renderToken) return;
    imageFile = null;
    showImagePreview();
    setImageMessage(error.message || "사진을 열지 못했습니다.");
  } finally {
    releaseUpload();
  }
}

function paintOcrStatus() {
  var next = ocrStatusQueued;
  if (!next || !els.ocrStatus) return;
  if (els.ocrStatusText) els.ocrStatusText.textContent = next.text || "";
  else els.ocrStatus.textContent = next.text || "";
  els.ocrStatus.classList.toggle("hidden", !next.text);
  els.ocrStatus.classList.toggle("is-busy", Boolean(next.busy));
  els.ocrStatus.classList.toggle("is-warn", Boolean(next.warn));
  var ratio = typeof next.progress === "number" ? Math.max(0, Math.min(1, next.progress)) : -1;
  var showBar = Boolean(next.busy) && ratio >= 0;
  if (els.ocrProgressTrack) els.ocrProgressTrack.classList.toggle("hidden", !showBar);
  if (els.ocrProgressBar && showBar) els.ocrProgressBar.style.width = Math.round(ratio * 100) + "%";
}

function setOcrStatus(text, busy, warn, progress) {
  ocrStatusQueued = { text: text, busy: busy, warn: warn, progress: progress };
  if (!busy) {
    if (ocrStatusFrame) window.cancelAnimationFrame(ocrStatusFrame);
    ocrStatusFrame = 0;
    paintOcrStatus();
    return;
  }
  if (ocrStatusFrame) return;
  ocrStatusFrame = window.requestAnimationFrame(function () {
    ocrStatusFrame = 0;
    paintOcrStatus();
  });
}

function yieldToUi() {
  return new Promise(function (resolve) {
    window.requestAnimationFrame(function () {
      window.setTimeout(resolve, 0);
    });
  });
}

function remember(cache, key, value) {
  if (cache.has(key)) cache.delete(key);
  cache.set(key, value);
  if (cache.size > 80) cache.delete(cache.keys().next().value);
  return value;
}

function scheduleSourceNote() {
  window.clearTimeout(sourceNoteTimer);
  sourceNoteTimer = window.setTimeout(updateSourceNote, 140);
}

function writePassage(text) {
  els.passage.value = text;
  updateSourceNote();
  els.passage.focus();
}

function normalizeOcrPunctuation(raw) {
  var text = String(raw || "")
    .replace(/[．。]/g, ".")
    .replace(/！/g, "!")
    .replace(/？/g, "?")
    .replace(/[…⋯]/g, "...")
    .replace(/[·•∙⋅‧▪◦]/g, " ");
  text = text.replace(/(?:\.\s*){2,}/g, ".");
  text = text.replace(/(?:[!?]\s*){2,}/g, function (run) {
    return run.indexOf("?") === -1 ? "!" : "?";
  });
  text = text.replace(/[.!?]{2,}/g, function (run) {
    if (run.indexOf("?") !== -1) return "?";
    if (run.indexOf("!") !== -1) return "!";
    return ".";
  });
  text = text.replace(/,+/g, ",").replace(/;+/g, ";");
  text = text.replace(/\.[,;]+/g, ".").replace(/[,;]+\./g, ",");
  var chars = text.split("");
  var out = [];
  var i;
  for (i = 0; i < chars.length; i += 1) {
    var ch = chars[i];
    if (ch !== "." && ch !== "!" && ch !== "?" && ch !== "," && ch !== ";") {
      out.push(ch);
      continue;
    }
    var prev = i > 0 ? chars[i - 1] : "";
    var next = i + 1 < chars.length ? chars[i + 1] : "";
    var prevLetter = /[A-Za-z]/.test(prev);
    var nextLetter = /[A-Za-z]/.test(next);
    var decimal = ch === "." && /\d/.test(prev) && /\d/.test(next);
    var abbrev = ch === "." && isAbbreviationPeriod(text, i);
    if (decimal || abbrev) {
      out.push(ch);
      var continuesInitial = /[A-Z]/.test(next) && chars[i + 2] === ".";
      if (/[A-Z]/.test(next) && !continuesInitial) out.push(" ");
      continue;
    }
    if (prevLetter && nextLetter) {
      if ((ch === "." || ch === "!" || ch === "?") && /[A-Z]/.test(next)) {
        out.push(ch);
        out.push(" ");
        continue;
      }
      if (ch === "," || ch === ";") {
        out.push(ch);
        out.push(" ");
        continue;
      }
      out.push(" ");
      continue;
    }
    if (!prev || /\s/.test(prev)) {
      var look = i + 1;
      while (look < chars.length && /\s/.test(chars[look])) look += 1;
      var follower = chars[look] || "";
      var keepEnd = ch === "!" || ch === "?" || /[A-Z]/.test(follower);
      if (!follower) continue;
      if (ch === "." && /[a-z]/.test(follower)) continue;
      if (keepEnd || ch === "," || ch === ";") {
        var tail = out.length - 1;
        while (tail >= 0 && /\s/.test(out[tail])) tail -= 1;
        if (tail >= 0 && /[A-Za-z0-9"”'’]/.test(out[tail])) {
          while (out.length - 1 > tail) out.pop();
          out.push(ch);
          out.push(" ");
          while (i + 1 < chars.length && /\s/.test(chars[i + 1])) i += 1;
        }
      }
      continue;
    }
    if (prevLetter || /["“”'’)\]]/.test(prev) || /["“”'’)\]]/.test(next)) {
      out.push(ch);
      continue;
    }
    if (/\s/.test(next)) {
      if (ch === "." && /\d/.test(prev)) out.push(ch);
      continue;
    }
    out.push(ch);
  }
  return out.join("")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/[ \t]+([,.;:!?])/g, "$1")
    .replace(/^[ \t]*[.!?,;:]+[ \t]*/g, "")
    .trim();
}

function cleanOcrText(raw) {
  var text = String(raw || "")
    .replace(/\r/g, "")
    .replace(/[^\S\n]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n");
  return normalizeOcrPunctuation(normalizeVocabAnnotation(text)).trim();
}

function vocabStars(mark) {
  var count = String(mark || "").match(/[*＊∗✱✲✳✶★☆※†‡+＋•·∙]/g);
  var size = count ? count.length : 1;
  if (size < 1) size = 1;
  if (size > 3) size = 3;
  return new Array(size + 1).join("*");
}

function parseVocabEntries(line) {
  var source = String(line || "").trim();
  var mark = "[*＊∗✱✲✳✶★☆※†‡+＋•·∙]";
  var run = mark + "(?:\\s*" + mark + "){0,2}";
  if (!source || !new RegExp("^" + run + "\\s*[A-Za-z]").test(source)) return [];
  var pattern = new RegExp("(" + run + ")\\s*([A-Za-z][A-Za-z'’-]*)\\s*[:：]\\s*([\\s\\S]*?)(?=\\s+" + run + "\\s*[A-Za-z]|$)", "g");
  var entries = [];
  var match;
  while ((match = pattern.exec(source))) {
    var meaning = match[3].replace(/\s+/g, " ").trim();
    if (!/[가-힣]/.test(meaning)) return [];
    entries.push({ mark: match[1], word: match[2], meaning: meaning });
  }
  if (entries.length) return entries;
  var loose = source.match(new RegExp("^(" + run + ")\\s*([A-Za-z][A-Za-z'’-]*)\\s+([가-힣].+)$"));
  if (!loose || /[:：]/.test(source)) return [];
  return [{ mark: loose[1], word: loose[2], meaning: loose[3].replace(/\s+/g, " ").trim() }];
}

function formatVocabEntry(entry) {
  var meaning = String(entry.meaning || "").replace(/\s+/g, " ").trim();
  meaning = meaning.replace(/^(?:[+＋*＊∗✱]+\s*)+/, "").replace(/(?:\s*[+＋*＊∗✱]+)+$/, "").trim();
  return vocabStars(entry.mark) + " " + String(entry.word || "").trim() + ": " + meaning;
}

function normalizeVocabAnnotation(text) {
  return String(text || "").split("\n").map(function (line) {
    var entries = parseVocabEntries(line);
    if (!entries.length) return line;
    return entries.map(formatVocabEntry).join("\n");
  }).join("\n");
}

function vocabAnnotationHtml(text) {
  var entries = [];
  String(text || "").split("\n").forEach(function (line) {
    parseVocabEntries(line).forEach(function (entry) { entries.push(entry); });
  });
  return entries.map(function (entry) {
    var line = formatVocabEntry(entry);
    var parts = line.match(/^(\*+)\s+([^:]+):\s*(.*)$/);
    return '<p class="vocab-note"><span class="vocab-mark">' + textBlock(parts[1])
      + '</span> <span class="vocab-word">' + textBlock(parts[2])
      + "</span>: <span class=\"vocab-meaning\">" + textBlock(parts[3]) + "</span></p>";
  }).join("");
}

function renderVocabNotes(text) {
  if (!els.vocabNotes) return;
  var html = vocabAnnotationHtml(text);
  els.vocabNotes.innerHTML = html;
  els.vocabNotes.classList.toggle("hidden", !html);
}

function sanitizeOcrGlyphs(text) {
  return String(text || "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uFFFD\uFFFE\uFFFF]/g, "")
    .replace(/[\uE000-\uF8FF]/g, "")
    .replace(/[®©™℠℗ⓇⓒⒸ]/g, " ")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .trim();
}

function cleanChoiceBody(text) {
  return sanitizeOcrGlyphs(stripChoicePrefix(text)).replace(/^[®©™℠℗ⓇⓒⒸ@#*•·∙]+\s*/, "").trim();
}

function normalizeOptionMarks(text) {
  var marks = {
    "①": "1.", "②": "2.", "③": "3.", "④": "4.", "⑤": "5.",
    "⑥": "6.", "⑦": "7.", "⑧": "8.", "⑨": "9.", "⑩": "10.",
    "⑴": "1.", "⑵": "2.", "⑶": "3.", "⑷": "4.", "⑸": "5.",
    "❶": "1.", "❷": "2.", "❸": "3.", "❹": "4.", "❺": "5.",
    "➀": "1.", "➁": "2.", "➂": "3.", "➃": "4.", "➄": "5.",
    "㊀": "1.", "㊁": "2.", "㊂": "3.", "㊃": "4.", "㊄": "5."
  };
  return String(text || "").replace(/[①②③④⑤⑥⑦⑧⑨⑩⑴⑵⑶⑷⑸❶❷❸❹❺➀➁➂➃➄㊀㊁㊂㊃㊄]/g, function (ch) {
    return marks[ch] + " ";
  }).replace(/(^|\n)\s*[©Ⓒⓒ]\s*/g, function (_, lead) {
    return lead + "1. ";
  }).replace(/(^|\n)\s*@\s*(?=[A-Z가-힣])/g, function (_, lead) {
    return lead + "2. ";
  }).replace(/(^|\n)\s*(?:\(([1-5])\)|([1-5])\))\s*/g, function (_, lead, wrapped, plain) {
    return lead + (wrapped || plain) + ". ";
  }).replace(/(^|\n)\s*([1-5])\s*[.．](?!\d)\s*/g, function (_, lead, number) {
    return lead + number + ". ";
  }).replace(/[ \t]{2,}/g, " ");
}

function stripChoicePrefix(text) {
  return String(text || "").replace(/^\s*(?:[0-9]{1,2}\s*[.．)]\s*|[©Ⓒⓒ@®]\s*|[①②③④⑤⑥⑦⑧⑨⑩⑴⑵⑶⑷⑸❶❷❸❹❺➀➁➂➃➄]\s*|[（(]\s*[0-9]{1,2}\s*[)）]\s*)/, "").trim();
}

function stampChoiceNumber(text, number) {
  var body = cleanChoiceBody(text);
  if (!body) body = sanitizeOcrGlyphs(String(text || "").replace(/^\s*[^\s]+\s*/, ""));
  return number + ". " + body.trim();
}

function looksLikeBrokenMark(text) {
  return /^\s*(?:[©Ⓒⓒ@®]|[①②③④⑤⑥⑦⑧⑨⑩⑴⑵⑶⑷⑸❶❷❸❹❺➀➁➂➃➄]|[（(]\s*[0-9]{1,2}\s*[)）]|[0-9]{1,2}\s*[).．])/.test(String(text || ""));
}

function choiceZoneLines(lines) {
  var bottom = 0;
  lines.forEach(function (line) {
    if (line.y1 > bottom) bottom = line.y1;
  });
  if (!bottom) return [];
  var lower = lines.filter(function (line) { return line.y0 >= bottom * 0.48; });
  var marked = lower.filter(function (line) {
    var normalized = normalizeOptionMarks(line.text);
    return looksLikeBrokenMark(line.text) || /^[1-5]\.\s+\S/.test(normalized);
  });
  if (marked.length >= 2) return marked;
  var shortLines = lower.filter(function (line) {
    var role = classifyOcrLine(normalizeVocabAnnotation(normalizeOptionMarks(line.text)));
    return role !== "vocab" && role !== "question" && String(line.text || "").length < 140;
  });
  if (shortLines.length >= 2 && shortLines.length <= 5) return shortLines;
  return [];
}

function writeLineText(data, line, text) {
  function paint(list) {
    (list || []).forEach(function (item) {
      var box = item && item.bbox || {};
      if (Math.abs((Number(box.y0) || 0) - line.y0) < 0.5 && Math.abs((Number(box.x0) || 0) - line.x0) < 0.5) {
        item.text = text;
      }
    });
  }
  paint(data && data.lines);
  (data && data.blocks || []).forEach(function (block) {
    (block.paragraphs || []).forEach(function (paragraph) {
      paint(paragraph.lines);
    });
  });
}

function assignSequentialChoiceNumbers(lines) {
  var ordered = orderOcrLines(lines);
  var zone = choiceZoneLines(ordered);
  zone.forEach(function (line, index) {
    line.sequence = index + 1;
  });
  return zone;
}

async function refineChoiceDigits(worker, image, data) {
  var zone = assignSequentialChoiceNumbers(ocrLineRecords(data));
  zone.forEach(function (line) {
    writeLineText(data, line, stampChoiceNumber(line.text, line.sequence));
  });
  return data;
}

function ocrLineRecords(data) {
  var source = data && data.lines;
  if ((!source || !source.length) && data && data.blocks) {
    source = [];
    data.blocks.forEach(function (block) {
      (block.paragraphs || []).forEach(function (paragraph) {
        (paragraph.lines || []).forEach(function (line) { source.push(line); });
      });
    });
  }
  return (source || []).map(function (line) {
    var box = line && line.bbox || {};
    var text = line && line.text;
    if (!text && line && line.words) {
      text = line.words.map(function (word) { return word && word.text || ""; }).join(" ");
    }
    return {
      text: String(text || "").replace(/\s+/g, " ").trim(),
      x0: Number(box.x0) || 0,
      y0: Number(box.y0) || 0,
      y1: Number(box.y1) || 0
    };
  }).filter(function (line) { return line.text; });
}

function orderOcrLines(lines) {
  return lines.slice().sort(function (a, b) {
    var ay = Number(a.y0) || 0;
    var by = Number(b.y0) || 0;
    var height = Math.max(8, (((Number(a.y1) || ay) - ay) + ((Number(b.y1) || by) - by)) / 4);
    if (Math.abs(ay - by) > height) return ay - by;
    return (Number(a.x0) || 0) - (Number(b.x0) || 0);
  });
}

function isChoiceLine(text) {
  var clean = String(text || "").trim();
  if (!clean) return false;
  if (looksLikeBrokenMark(clean)) return true;
  return /^[1-5]\.\s+\S/.test(normalizeOptionMarks(clean));
}

function classifyOcrLine(text) {
  var clean = String(text || "").trim();
  if (!clean) return "empty";
  var hangul = (clean.match(/[가-힣]/g) || []).length;
  var latin = (clean.match(/[A-Za-z]/g) || []).length;
  if (/^[1-5]\.\s+\S/.test(clean)) return "choice";
  if (/다음|밑줄|빈칸|주어진|글의|내용과|고르|적절|일치|불일치|요지|주제|제목/.test(clean) && hangul >= 2) return "question";
  if (parseVocabEntries(clean).length || /[*＊]/.test(clean) || /[A-Za-z]{3,}\s*[:：]\s*[가-힣]/.test(clean)) return "vocab";
  if (hangul >= 2 && latin >= 3 && hangul >= latin && clean.length < 180 && !/[?]/.test(clean)) return "vocab";
  if (hangul > latin && hangul >= 4) return "question";
  return "passage";
}

function stripScoreMarks(text) {
  return String(text || "")
    .replace(/[\[【［(（]\s*\d{1,2}(?:\s*[.．]\s*\d+)?\s*점\s*[\]】］)）]/g, " ")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function isExamStem(text) {
  var value = String(text || "").trim();
  if (!value || parseVocabEntries(value).length) return false;
  var hangul = (value.match(/[가-힣]/g) || []).length;
  if (hangul < 4) return false;
  return /다음\s*글|밑줄\s*친|빈칸에|주어진\s*글|가장\s*적절한|고르시오|골라|내용과\s*일치|일치하지|불일치|요지|주제|제목|흐름으로|순서에|삽입하|요약하|지칭|어법|어휘의\s*쓰임|배점|들어가기에/.test(value);
}

function salvageEnglish(text) {
  var parts = String(text || "").split(/(?<=[?？.])\s+(?=[A-Z])/);
  if (parts.length < 2) return "";
  var tail = parts.slice(1).join(" ").trim();
  var latin = (tail.match(/[A-Za-z]/g) || []).length;
  var hangul = (tail.match(/[가-힣]/g) || []).length;
  if (latin >= 20 && latin > hangul) return tail;
  return "";
}

function extractExamBody(text) {
  var kept = [];
  String(text || "").split(/\n/).forEach(function (rawLine) {
    var line = stripScoreMarks(String(rawLine || "").replace(/[ \t]+/g, " ").trim());
    if (!line) return;
    var vocab = normalizeVocabAnnotation(line);
    if (parseVocabEntries(line).length || parseVocabEntries(vocab).length) {
      kept.push(vocab);
      return;
    }
    var head = line.match(/^\s*(?:[\[【［(（]\s*(\d{1,2})\s*[\]】］)）]|(\d{1,2})\s*[.．)](?!\d))\s*([\s\S]*)$/);
    if (head) {
      var number = Number(head[1] || head[2]);
      var rest = stripScoreMarks(head[3] || "");
      if (!rest || isExamStem(rest) || isExamStem(line)) {
        var saved = salvageEnglish(rest);
        if (saved) kept.push(saved);
        return;
      }
      if (number >= 1 && number <= 5) return;
      line = rest;
    }
    if (/^\s*[\[【［(（]?\s*\d{1,2}\s*점\s*[\]】］)）]?\s*$/.test(line)) return;
    if (isExamStem(line)) {
      var savedStem = salvageEnglish(line);
      if (savedStem) kept.push(savedStem);
      return;
    }
    if (isChoiceLine(line)) return;
    var hangul = (line.match(/[가-힣]/g) || []).length;
    var latin = (line.match(/[A-Za-z]/g) || []).length;
    if (hangul >= 6 && latin < 8) return;
    kept.push(line);
  });
  return kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

function analysisPassage(text) {
  return extractExamBody(text).split("\n").map(function (line) {
    var value = line.trim();
    if (!value) return "";
    if (parseVocabEntries(value).length && !/[.!?…]$/.test(value)) return value + ".";
    return value;
  }).filter(Boolean).join("\n");
}

function structureOcrText(data) {
  var rows = orderOcrLines(ocrLineRecords(data)).map(function (line) {
    var text = sanitizeOcrGlyphs(normalizeOptionMarks(normalizeOcrPunctuation(normalizeVocabAnnotation(line.text))));
    var role = isChoiceLine(line.text) || isChoiceLine(text) ? "choice" : classifyOcrLine(text);
    return { text: text, role: role, y0: line.y0, x0: line.x0 };
  }).filter(function (row) { return row.text && row.role !== "empty"; });
  if (!rows.length) return sanitizeOcrGlyphs(normalizeOptionMarks(cleanOcrText(data && data.text)));
  var cluster = [];
  var index = rows.length - 1;
  while (index >= 0 && (rows[index].role === "choice" || isChoiceLine(rows[index].text))) {
    cluster.push(index);
    index -= 1;
  }
  cluster.reverse().forEach(function (rowIndex, order) {
    rows[rowIndex].role = "choice";
    rows[rowIndex].text = stampChoiceNumber(rows[rowIndex].text, order + 1);
  });
  var blocks = [];
  rows.forEach(function (row) {
    var last = blocks[blocks.length - 1];
    if (!last || last.role !== row.role) blocks.push({ role: row.role, lines: [row.text] });
    else last.lines.push(row.text);
  });
  return blocks.map(function (block) {
    return block.lines.join(block.role === "passage" ? " " : "\n");
  }).filter(Boolean).join("\n\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

function applyOcrFallback() {
  writePassage(SAMPLE_PASSAGE);
  setOcrStatus(OCR_FAIL, false, true);
}

function resetOcrWorker() {
  var worker = ocrWorker;
  ocrWorker = null;
  ocrWorkerPromise = null;
  ocrWorkerToken += 1;
  if (worker && worker.terminate) worker.terminate();
}

function loadOcrWorker() {
  if (ocrWorker) return Promise.resolve(ocrWorker);
  if (ocrWorkerPromise) return ocrWorkerPromise;
  if (!window.Tesseract || typeof Tesseract.createWorker !== "function") {
    return Promise.reject(new Error("ocr-library"));
  }
  var token = ++ocrWorkerToken;
  ocrWorkerPromise = Tesseract.createWorker("kor+eng", 1, {
    workerPath: "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js",
    corePath: "https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1",
    langPath: "https://cdn.jsdelivr.net/gh/naptha/tessdata@gh-pages/4.0.0_fast",
    cacheMethod: "write",
    gzip: true,
    logger: function (message) {
      if (ocrListen !== ocrJob || !message) return;
      var status = String(message.status || "");
      var label = "글자 인식을 준비하고 있습니다";
      if (status === "recognizing text") label = "사진에서 한글과 영어를 읽고 있습니다";
      else if (status.indexOf("language") >= 0) label = "한국어와 영어 인식 데이터를 받는 중입니다. 처음 한 번은 조금 걸립니다";
      else if (status.indexOf("core") >= 0 || status.indexOf("initializing") >= 0) label = "글자 인식 엔진을 준비하고 있습니다";
      var progress = typeof message.progress === "number" ? message.progress : null;
      var pct = progress == null ? "…" : "… " + Math.round(progress * 100) + "%";
      setOcrStatus(label + pct, true, false, progress);
    }
  }).then(function (worker) {
    if (token !== ocrWorkerToken) {
      if (worker && worker.terminate) worker.terminate();
      throw new Error("ocr-reset");
    }
    ocrWorker = worker;
    ocrWorkerPromise = null;
    return worker;
  }).catch(function (error) {
    if (token === ocrWorkerToken) {
      ocrWorker = null;
      ocrWorkerPromise = null;
    }
    throw error;
  });
  return ocrWorkerPromise;
}

function warmOcrWorker() {
  loadOcrWorker().catch(function () { });
}

function stopOcrListen(job) {
  if (ocrListen === job) ocrListen = 0;
}

async function runOcr(job, dataUrl) {
  if (job !== ocrJob) return;
  var timedOut = false;
  var timer = window.setTimeout(function () {
    timedOut = true;
    if (job !== ocrJob) return;
    stopOcrListen(job);
    resetOcrWorker();
    applyOcrFallback();
  }, 120000);
  try {
    var worker = await loadOcrWorker();
    if (timedOut || job !== ocrJob) return;
    var result = await worker.recognize(dataUrl);
    if (timedOut || job !== ocrJob) return;
    setOcrStatus("읽어 낸 글을 정리하고 있습니다…", true, false, 1);
    await yieldToUi();
    var data = await refineChoiceDigits(worker, dataUrl, result && result.data || {});
    if (timedOut || job !== ocrJob) return;
    window.clearTimeout(timer);
    stopOcrListen(job);
    var text = structureOcrText(data);
    var latin = (text.match(/[A-Za-z]/g) || []).length;
    var hangul = (text.match(/[가-힣]/g) || []).length;
    var confidence = typeof data.confidence === "number" ? data.confidence : 0;
    var weak = (hangul < 8 && latin < 40) || (confidence > 0 && confidence < 30 && hangul + latin < 40);
    if (weak) {
      applyOcrFallback();
      return;
    }
    var body = extractExamBody(text);
    var bodyLatin = (body.match(/[A-Za-z]/g) || []).length;
    writePassage(bodyLatin >= 20 ? body : text);
    setOcrStatus("사진에서 한글 " + hangul.toLocaleString("ko-KR") + "자와 영어 " + latin.toLocaleString("ko-KR") + "자를 읽었습니다. 아래 칸에서 맞는지 확인하고, 틀린 곳은 직접 고치세요.", false, false);
  } catch (error) {
    window.clearTimeout(timer);
    if (timedOut || job !== ocrJob) return;
    stopOcrListen(job);
    resetOcrWorker();
    applyOcrFallback();
  }
}

function readImageText(image) {
  if (!image || !image.dataUrl) return;
  var job = ++ocrJob;
  ocrListen = job;
  var dataUrl = image.dataUrl;
  setOcrStatus("사진에서 글자를 읽고 있습니다…", true, false);
  ocrQueue = ocrQueue.then(function () {
    return runOcr(job, dataUrl);
  }).catch(function () { });
}

function ApiError(message, status) {
  this.name = "ApiError";
  this.message = message;
  this.status = status || 0;
}
ApiError.prototype = Object.create(Error.prototype);

function messageText(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content.map(function (part) {
      return part && (part.text || part.content) || "";
    }).join("");
  }
  return "";
}

async function readError(response) {
  var detail = response.status + " " + response.statusText;
  try {
    var body = await response.json();
    if (body.error && (body.error.message || body.error.status)) {
      detail = body.error.message || body.error.status;
    }
  } catch (error) {
    /* 본문이 JSON이 아니면 상태 코드만 보여 줍니다. */
  }
  if (response.status === 401 || response.status === 403) {
    return "키가 거부되었습니다. 키와 선택한 서비스가 같은지 확인해 주세요. (" + detail + ")";
  }
  if (response.status === 429) {
    return "요청이 많거나 사용 한도에 걸렸습니다. 잠시 뒤 다시 시도해 주세요. (" + detail + ")";
  }
  return "API 오류 (" + response.status + "): " + detail;
}

function networkMessage() {
  if (location.protocol === "file:") {
    return "파일을 더블클릭해서 열면 브라우저가 API 응답을 막을 수 있습니다. 이 폴더에서 python3 server.py 를 실행한 뒤 http://localhost:8000 으로 여세요.";
  }
  return "API 서버에 연결하지 못했습니다. 인터넷을 확인하고, OpenAI가 계속 막히면 설정에서 Gemini로 바꿔 보세요.";
}

async function askOpenAI(settings, system, userText, image, temperature, signal) {
  var attempts = [
    { json: true, temperature: true },
    { json: false, temperature: false }
  ];
  var lastError = null;
  for (var i = 0; i < attempts.length; i += 1) {
    try {
      return await openAIOnce(settings, system, userText, image, temperature, signal, attempts[i]);
    } catch (error) {
      if (error.name === "AbortError") throw error;
      lastError = error;
      var retry = error instanceof ApiError && (error.status === 400 || /response_format|temperature|json_object|unsupported|image/i.test(error.message));
      if (!retry) throw error;
    }
  }
  throw lastError;
}

function visionImage(image) {
  if (!image || !image.dataUrl) return null;
  var dataUrl = String(image.dataUrl).replace(/\s/g, "");
  var match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/);
  if (!match || match[2].length < 32) return null;
  return { dataUrl: "data:" + match[1] + ";base64," + match[2], mime: match[1], base64: match[2] };
}

function openAIEndpoint(settings) {
  var base = String(settings && settings.baseUrl || DEFAULT_BASE).trim();
  var allowed = /^https:\/\//i.test(base) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(base);
  if (!allowed) base = DEFAULT_BASE;
  return base.replace(/\/+$/, "").replace(/\/chat\/completions$/, "") + "/chat/completions";
}

function isConnectionError(error) {
  var message = String(error && error.message || "");
  return /연결하지 못했습니다|더블클릭|Failed to fetch|NetworkError|network|Load failed|인터넷|ECONN|타임아웃|CORS|cross-origin/i.test(message);
}

function canSimulate(error) {
  var message = String(error && error.message || "");
  return !/사진을 읽지|JPG 또는 PNG/.test(message);
}

function simulationReason(error, timedOut) {
  if (timedOut) return "응답 시간이 넘어 예시로 표시";
  var status = error && error.status;
  if (status === 401 || status === 403) return "키가 거부되어 예시로 표시";
  if (status === 429) return "사용 한도로 예시로 표시";
  if (status >= 500) return "서버 오류로 예시로 표시";
  if (isConnectionError(error)) return "API에 연결하지 못해 예시로 표시";
  return "API 응답 오류로 예시로 표시";
}

async function openAIOnce(settings, system, userText, image, temperature, signal, attempt) {
  var packed = visionImage(image);
  if (image && !packed) throw new ApiError("사진 데이터를 읽지 못했습니다. JPG 또는 PNG로 다시 올려 주세요.");
  var userContent = userText;
  if (packed) {
    userContent = [
      { type: "text", text: userText },
      { type: "image_url", image_url: { url: packed.dataUrl, detail: "high" } }
    ];
  }
  var body = {
    model: settings.model,
    messages: [
      { role: "system", content: system },
      { role: "user", content: userContent }
    ]
  };
  if (attempt.temperature) body.temperature = temperature;
  if (attempt.json) body.response_format = { type: "json_object" };
  if (/^(gpt-5|gpt-6|o\d)/.test(settings.model)) body.max_completion_tokens = 5000;
  else body.max_tokens = 4000;

  var response;
  try {
    response = await fetch(openAIEndpoint(settings), {
      method: "POST",
      signal: signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + settings.apiKey
      },
      body: JSON.stringify(body)
    });
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new ApiError(networkMessage());
  }
  if (!response.ok) throw new ApiError(await readError(response), response.status);
  var data = await response.json();
  var refusal = data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.refusal;
  if (refusal) throw new ApiError(String(refusal));
  var text = messageText(data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content);
  if (!text.trim()) throw new ApiError("모델 응답이 비어 있습니다. 다른 모델로 다시 시험해 주세요.");
  return { text: text, tokens: data.usage && data.usage.total_tokens || 0 };
}

async function askGemini(settings, system, userText, image, temperature, signal, schema) {
  try {
    return await geminiOnce(settings, system, userText, image, temperature, signal, true, schema);
  } catch (error) {
    if (error.name === "AbortError") throw error;
    var schemaProblem = schema && error instanceof ApiError && error.status === 400 && /schema|responseSchema|unknown name/i.test(error.message);
    var mimeProblem = error instanceof ApiError && /responseMimeType|response_mime|mime type|unknown name|responseSchema|schema/i.test(error.message);
    if (!schemaProblem && !mimeProblem) throw error;
    return geminiOnce(settings, system, userText, image, temperature, signal, !mimeProblem, null);
  }
}

async function geminiOnce(settings, system, userText, image, temperature, signal, forceJson, schema) {
  var packed = visionImage(image);
  if (image && !packed) throw new ApiError("사진 데이터를 읽지 못했습니다. JPG 또는 PNG로 다시 올려 주세요.");
  var parts = [];
  if (packed) {
    parts.push({
      inline_data: {
        mime_type: packed.mime,
        data: packed.base64
      }
    });
  }
  parts.push({ text: userText });
  var modelName = String(settings.model || defaultModel("gemini")).trim() || defaultModel("gemini");
  var endpoint = "https://generativelanguage.googleapis.com/v1beta/models/"
    + encodeURIComponent(modelName) + ":generateContent";
  var generationConfig = { temperature: temperature };
  if (forceJson) generationConfig.responseMimeType = "application/json";
  if (schema) generationConfig.responseSchema = schema;
  var response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      cache: "no-store",
      signal: signal,
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": settings.apiKey
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system || "" }] },
        contents: [{ role: "user", parts: parts }],
        generationConfig: generationConfig
      })
    });
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new ApiError(networkMessage());
  }
  if (!response.ok) throw new ApiError(await readError(response), response.status);
  var data = await response.json();
  var block = data.promptFeedback && data.promptFeedback.blockReason;
  if (block) throw new ApiError("요청이 안전 정책으로 차단되었습니다. (" + block + ")");
  var partsOut = data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts || [];
  var text = partsOut.map(function (part) { return part.text || ""; }).join("");
  if (!text.trim()) throw new ApiError("모델 응답이 비어 있습니다. 모델 이름을 확인해 주세요.");
  var tokens = data.usageMetadata && data.usageMetadata.totalTokenCount || 0;
  return { text: text, tokens: tokens };
}

function askModel(settings, system, userText, image, temperature, signal) {
  if (settings.provider === "gemini") {
    return askGemini(settings, system, userText, image, temperature, signal);
  }
  return askOpenAI(settings, system, userText, image, temperature, signal);
}

async function refreshEnvGemini() {
  envGeminiReady = false;
  try {
    var response = await fetch("/api/gemini/status", { cache: "no-store" });
    if (!response.ok) return;
    var data = await response.json();
    envGeminiReady = Boolean(data && data.configured);
    envGeminiModel = data && data.model ? String(data.model) : defaultModel("gemini");
  } catch (error) {
    envGeminiReady = false;
  }
}

async function resolveGeminiSettings(task) {
  await refreshEnvGemini();
  if (envGeminiReady) {
    return {
      provider: "gemini",
      fromEnv: true,
      model: envGeminiModel || defaultModel("gemini"),
      apiKey: "env"
    };
  }
  var saved = loadSettings();
  if (task === "translate" && !(saved && saved.provider === "gemini")) return null;
  return saved;
}

async function askGeminiFromEnv(system, userText, image, temperature, signal, schema, extraPayload) {
  var packed = image ? visionImage(image) : null;
  if (image && !packed) throw new ApiError("사진 데이터를 읽지 못했습니다. JPG 또는 PNG로 다시 올려 주세요.");
  var extra = extraPayload && typeof extraPayload === "object" ? extraPayload : {};
  async function post(activeSchema) {
    var response;
    try {
      response = await fetch("/api/gemini", {
        method: "POST",
        cache: "no-store",
        signal: signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: envGeminiModel || defaultModel("gemini"),
          task: extra.task || selectedTask,
          gradeLevel: extra.gradeLevel || selectedGradeLevel,
          difficulty: extra.gradeLevel || selectedGradeLevel,
          passage: extra.passage || "",
          system: system,
          user: userText,
          temperature: temperature,
          schema: activeSchema || null,
          image: packed ? { mime: packed.mime, base64: packed.base64 } : null
        })
      });
    } catch (error) {
      if (error.name === "AbortError") throw error;
      throw new ApiError(networkMessage());
    }
    var body = {};
    try {
      body = await response.json();
    } catch (error) {
      body = {};
    }
    if (!response.ok) throw new ApiError(body.error || ("API 오류 (" + response.status + ")"), response.status);
    if (!String(body.text || "").trim()) throw new ApiError("모델 응답이 비어 있습니다. 모델 이름을 확인해 주세요.");
    return { text: body.text, tokens: body.tokens || 0 };
  }
  try {
    return await post(schema);
  } catch (error) {
    if (error.name === "AbortError" || !schema) throw error;
    if (!(error instanceof ApiError) || error.status !== 400) throw error;
    if (!/schema|responseMime|mime type|unknown name/i.test(error.message)) throw error;
    return post(null);
  }
}

function parseModelJson(text) {
  var trimmed = String(text || "").trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  var start = trimmed.indexOf("{");
  var end = trimmed.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("JSON 아님");
  return JSON.parse(trimmed.slice(start, end + 1));
}

function buildUserPrompt(instruction, passage, hasImage, task, gradeLevel) {
  var source = passage || "(텍스트 없음. 첨부 이미지를 읽어 영어 지문을 복원하세요.)";
  var chunkSpec = "";
  if (passage && instruction.indexOf("직독직해") >= 0) {
    var sentenceList = segmentSentences(passage);
    source = sentenceList.map(function (sentence) {
      return slashSentence(sentence) + " //";
    }).join("\n");
    var specItems = sentenceList.map(function (sentence, idx) {
      var chunks = chunkParts(sentence);
      return (idx + 1) + "번 문장 (총 " + chunks.length + "개 청크): " + JSON.stringify(chunks);
    });
    chunkSpec = "\n\n[입력 문장별 고정 영어 청크 배열 (engChunks)]\n" + specItems.join("\n") + "\n위 각 문장의 engChunks 배열 순서와 개수를 절대 변경하지 말고, 문장 전체 통번역(fullKor)을 먼저 수행한 뒤 정확히 1:1로 대응하는 korChunks 배열(빈 문자열 및 누락 금지, 구분자 '/'·'//' 제외)을 반환하세요.";
  }
  var gradeSpec = "";
  if (task === "transform" || instruction.indexOf("변형 문제") >= 0) {
    var profile = GRADE_LEVELS[gradeLevel] || GRADE_LEVELS[selectedGradeLevel] || GRADE_LEVELS.G3;
    gradeSpec = "\n\n" + profile.promptSpec + "\n응답 JSON의 gradeLevel 필드는 \"" + profile.code + "\", gradeLabel 필드는 \"" + profile.badge + "\"로 설정하세요.";
  }
  var extra = hasImage
    ? "\n\n이미지가 첨부되어 있습니다. 텍스트가 비어 있을 때만 이미지를 읽고, 텍스트가 있으면 텍스트를 기준으로 하세요."
    : "";
  return instruction + extra + chunkSpec + gradeSpec + "\n\n지문:\n\"\"\"\n" + source + "\n\"\"\"";
}

function setHeading(task) {
  var info = TASKS[task];
  if (!info) {
    els.resultKicker.textContent = "READY";
    els.resultTitle.textContent = "분석 결과";
    return;
  }
  els.resultKicker.textContent = info.kicker;
  if (task === "transform") {
    var profile = GRADE_LEVELS[selectedGradeLevel] || GRADE_LEVELS.G3;
    els.resultTitle.textContent = info.title + " · " + profile.shortLabel;
  } else {
    els.resultTitle.textContent = info.title;
  }
}

function syncGradeLevelUI() {
  var profile = GRADE_LEVELS[selectedGradeLevel] || GRADE_LEVELS.G3;
  if (els.gradeBox) {
    var showGrade = selectedTask === "transform";
    els.gradeBox.classList.toggle("hidden", !showGrade);
    els.gradeBox.setAttribute("aria-hidden", showGrade ? "false" : "true");
  }
  if (els.gradeBadge) els.gradeBadge.textContent = profile.badge;
  if (els.gradeDesc) els.gradeDesc.textContent = profile.desc;
  document.querySelectorAll(".grade-tab").forEach(function (button) {
    var on = button.dataset.grade === profile.code;
    button.dataset.active = on ? "true" : "false";
    button.setAttribute("aria-checked", on ? "true" : "false");
  });
}

function markSelected() {
  document.querySelectorAll(".task-btn").forEach(function (button) {
    var on = button.dataset.task === selectedTask;
    button.dataset.active = on ? "true" : "false";
    button.setAttribute("aria-pressed", on ? "true" : "false");
  });
  syncGradeLevelUI();
}

function syncSubmitLabel(busy) {
  if (!els.submit) return;
  els.submit.disabled = Boolean(busy);
  els.submit.textContent = busy ? "분석 중…" : (isSubmitted ? "분석 제출" : "제출");
  if (!els.submitHint) return;
  els.submitHint.textContent = isSubmitted
    ? "분석을 고른 뒤 제출하면 결과가 오른쪽 칸에 나타납니다."
    : "지문을 넣은 뒤 제출하면 해석, 요약, 해설, 변형 문제가 열립니다.";
}

function setInputMessage(text) {
  if (!els.inputMessage) return;
  els.inputMessage.textContent = text || "";
  els.inputMessage.classList.toggle("hidden", !text);
}

function applyWorkspace(animate) {
  els.appScreen.dataset.ready = isSubmitted ? "true" : "false";
  [els.analysisTools, els.resultPanel].forEach(function (node) {
    if (!node) return;
    node.classList.toggle("is-concealed", !isSubmitted);
    node.setAttribute("aria-hidden", isSubmitted ? "false" : "true");
    if (!isSubmitted) node.classList.remove("is-revealed");
    if (isSubmitted && animate) {
      node.classList.remove("is-revealed");
      void node.offsetWidth;
      node.classList.add("is-revealed");
    }
  });
  syncSubmitLabel(false);
}

function revealWorkspace() {
  var passage = els.passage.value.trim();
  if (passage.length < 40 && !imageFile) {
    setInputMessage(passage
      ? "지문이 너무 짧습니다. 해석할 문장이 있는 한 문단을 넣어 주세요."
      : "영어 지문을 입력하거나, 지문이 보이는 사진을 올린 뒤 제출해 주세요.");
    return;
  }
  setInputMessage("");
  isSubmitted = true;
  applyWorkspace(true);
  if (window.matchMedia("(max-width: 1023px)").matches && els.analysisTools) {
    els.analysisTools.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

function resetWorkspace() {
  isSubmitted = false;
  setInputMessage("");
  applyWorkspace(false);
}

function setBusy(task, busy) {
  document.querySelectorAll(".task-btn, .grade-tab").forEach(function (button) {
    button.disabled = busy;
  });
  syncSubmitLabel(busy);
  markSelected();
}

function showResultActions(visible) {
  els.copyResult.classList.toggle("hidden", !visible);
  els.clearResult.classList.toggle("hidden", !visible);
}

function invalidatePendingWork() {
  renderToken += 1;
  var previous = abortController;
  abortController = null;
  if (previous) previous.abort();
  sentenceMemo.clear();
  slashMemo.clear();
  chunkMemo.clear();
  koreanMemo.clear();
  if (!els.resultBody) return;
  els.resultBody.classList.remove("is-revealed");
  els.resultBody.dataset.state = "empty";
  els.resultBody.innerHTML = "";
  if (els.emptyTemplate) els.resultBody.appendChild(els.emptyTemplate.content.cloneNode(true));
  if (els.resultMeta) els.resultMeta.textContent = "";
  showResultActions(false);
}

function renderEmpty() {
  setHeading(null);
  els.resultBody.dataset.state = "empty";
  els.resultBody.innerHTML = "";
  els.resultBody.appendChild(els.emptyTemplate.content.cloneNode(true));
  els.resultMeta.textContent = "아직 실행하지 않았습니다.";
  showResultActions(false);
  document.querySelectorAll(".task-btn").forEach(function (button) {
    button.disabled = false;
  });
  syncSubmitLabel(false);
  markSelected();
}

function renderLoading(task) {
  var info = TASKS[task];
  setHeading(task);
  els.resultBody.dataset.state = "loading";
  var extra = imageFile && !els.passage.value.trim() ? " 사진 속 글자를 함께 읽고 있습니다." : "";
  els.resultBody.innerHTML = ''
    + '<div class="wait-row">'
    + '<span class="spinner"></span>'
    + "<span>" + esc(info.loading + extra) + "</span></div>"
    + '<div class="progress-track" aria-hidden="true"><div id="task-progress-bar" class="progress-bar"></div></div>'
    + '<div class="skeleton" aria-hidden="true">'
    + '<div class="skel skel-lg"></div>'
    + '<div class="skel"></div>'
    + '<div class="skel skel-sm"></div></div>'
    + '<button type="button" id="cancel-run" class="btn-ghost mt-6 px-0">취소</button>';
  els.resultMeta.textContent = "응답을 기다리는 중입니다. 긴 지문이나 사진은 1분 안팎이 걸릴 수 있습니다.";
  showResultActions(false);
  document.getElementById("cancel-run").addEventListener("click", function () {
    if (abortController) abortController.abort();
  });
  if (window.matchMedia("(max-width: 1023px)").matches) {
    els.resultTitle.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

function renderError(message, extraHtml) {
  els.resultBody.dataset.state = "error";
  els.resultBody.innerHTML = ''
    + (extraHtml || "")
    + '<div class="error-box">'
    + textBlock(message) + "</div>";
  els.resultMeta.textContent = "";
  showResultActions(true);
}

function transcriptHtml(data) {
  var transcript = data && typeof data.transcript === "string" ? data.transcript.trim() : "";
  if (!transcript) return "";
  return ''
    + '<details class="transcript" open>'
    + '<summary>사진에서 읽은 지문</summary>'
    + '<p class="passage-face mt-3 text-[15px] leading-7 break-words">' + textBlock(transcript) + "</p></details>";
}

function answerNumber(value, optionCount) {
  if (typeof value === "number" && value >= 1 && value <= optionCount) return value;
  var text = String(value == null ? "" : value).trim();
  var circled = CIRCLED.indexOf(text);
  if (circled >= 0 && circled < optionCount) return circled + 1;
  var match = text.match(/[1-9]/);
  if (!match) return null;
  var number = Number(match[0]);
  return number >= 1 && number <= optionCount ? number : null;
}

function renderBlankPassage(passage) {
  return textBlock(passage).replace(/_{3,}|\[blank\]/gi, '<span class="blank-slot">________</span>');
}

function renderExplanationHtml(explanation, fallbackClue) {
  if (explanation && typeof explanation === "object" && !Array.isArray(explanation)) {
    var clues = asArray(explanation.passageClues).filter(function (c) {
      return c && (c.quote || c.translation || c.analysis);
    });
    var steps = asArray(explanation.stepByStepReasoning).map(function (s) {
      return String(s || "").trim();
    }).filter(Boolean);
    var distractors = asArray(explanation.distractorAnalysis).filter(function (d) {
      return d && d.choiceNumber;
    }).slice().sort(function (a, b) {
      return Number(a.choiceNumber) - Number(b.choiceNumber);
    });
    var sections = [];
    if (clues.length) {
      var clueCards = clues.map(function (c) {
        return ''
          + '<div class="exp-clue-card">'
          + (c.quote ? '<p class="exp-quote">“' + textBlock(c.quote) + '”</p>' : "")
          + (c.translation ? '<p class="exp-translation">→ ' + textBlock(c.translation) + "</p>" : "")
          + (c.analysis ? '<p class="exp-analysis">' + textBlock(c.analysis) + "</p>" : "")
          + "</div>";
      }).join("");
      sections.push(
        '<div class="exp-section">'
        + '<p class="exp-heading">1. 본문 핵심 단서 (Direct Passage Evidence)</p>'
        + '<div class="exp-clue-list">' + clueCards + "</div></div>"
      );
    } else if (fallbackClue) {
      sections.push('<p class="clue-box"><span class="navy font-semibold">출제 단서 · </span>' + textBlock(fallbackClue) + "</p>");
    }
    if (steps.length) {
      var stepItems = steps.map(function (step, idx) {
        return ''
          + '<li class="exp-step">'
          + '<span class="exp-step-no">STEP ' + String(idx + 1).padStart(2, "0") + "</span>"
          + "<span>" + textBlock(step) + "</span></li>";
      }).join("");
      sections.push(
        '<div class="exp-section">'
        + '<p class="exp-heading">2. 단계별 정답 도출 논리 (Step-by-Step Reasoning)</p>'
        + '<ol class="exp-steps">' + stepItems + "</ol></div>"
      );
    }
    if (distractors.length) {
      var choiceRows = distractors.map(function (d) {
        var idx = Number(d.choiceNumber) - 1;
        var mark = CIRCLED[idx] || (d.choiceNumber + ".");
        var ok = Boolean(d.isCorrect);
        var tag = String(d.verdictTag || (ok ? "정답" : "오답")).trim();
        return ''
          + '<li class="exp-choice-item' + (ok ? " is-correct-item" : "") + '">'
          + '<div class="exp-choice-head">'
          + '<span class="exp-choice-mark">' + esc(mark) + "</span>"
          + '<span class="exp-tag ' + (ok ? "exp-tag-ok" : "exp-tag-no") + '">' + esc(tag) + "</span>"
          + (d.choiceTranslation ? '<span class="exp-choice-tr">' + textBlock(d.choiceTranslation) + "</span>" : "")
          + "</div>"
          + (d.reason ? '<p class="exp-choice-reason">' + textBlock(d.reason) + "</p>" : "")
          + "</li>";
      }).join("");
      sections.push(
        '<div class="exp-section">'
        + '<p class="exp-heading">3. 선지별 정오답 상세 분석 (①~⑤)</p>'
        + '<ul class="exp-choice-list">' + choiceRows + "</ul></div>"
      );
    }
    if (sections.length) return sections.join("");
  }
  var legacyClue = fallbackClue
    ? '<p class="clue-box"><span class="navy font-semibold">출제 단서 · </span>' + textBlock(fallbackClue) + "</p>"
    : "";
  var legacyBody = String(explanation || "").trim();
  return legacyClue + (legacyBody ? '<p class="mt-2 text-sm leading-6">' + textBlock(legacyBody) + "</p>" : "");
}

function questionCard(item) {
  var options = asArray(item.options);
  var answer = answerNumber(item.answer, options.length);
  var optionHtml = options.map(function (option, index) {
    var body = cleanChoiceBody(String(option || ""));
    var mark = CIRCLED[index] || ((index + 1) + ".");
    return '<li class="choice" data-option="' + (index + 1) + '">'
      + '<span class="choice-no">' + esc(mark) + "</span> " + textBlock(body) + "</li>";
  }).join("");
  var answerMark = answer ? (CIRCLED[answer - 1] || (answer + ".")) : "번호 확인 필요";
  var badgeHtml = item.badge ? '<span class="q-badge">' + esc(item.badge) + "</span>" : "";
  var logicHtml = item.logicStructure
    ? '<p class="logic-box"><span class="navy font-semibold">논리 전개 구조 · </span>' + textBlock(item.logicStructure) + "</p>"
    : "";
  var explanationHtml = renderExplanationHtml(item.explanation, item.clue || "");
  return ''
    + '<article class="q-card" data-question data-question-type="' + esc(item.questionType || "") + '">'
    + '<div class="q-head"><p class="q-kicker">문제 ' + item.index + (item.typeLabel ? " · " + esc(item.typeLabel) : "") + "</p>" + badgeHtml + "</div>"
    + '<p class="mt-1.5 text-sm font-semibold">' + textBlock(item.instruction) + "</p>"
    + '<div class="mt-4">' + item.body + "</div>"
    + '<ol class="option-list">' + optionHtml + "</ol>"
    + '<button type="button" class="reveal" data-reveal>정답과 해설 보기</button>'
    + '<div class="answer-panel hidden" data-answer="' + (answer || "") + '">'
    + '<p class="navy text-sm font-semibold">정답 ' + esc(answerMark) + "</p>"
    + logicHtml
    + explanationHtml + "</div></article>";
}

var PHRASAL_VERBS = {
  "look after": 1, "look for": 1, "look into": 1, "look over": 1,
  "give in": 1, "take after": 1, "take in": 1, "take on": 1, "take over": 1, "take to": 1,
  "come across": 1, "come in": 1, "come on": 1, "come over": 1, "come by": 1, "come from": 1, "come to": 1,
  "go on": 1, "go through": 1, "go over": 1, "go after": 1, "go for": 1, "go by": 1,
  "get on": 1, "get in": 1, "get over": 1, "get through": 1, "get by": 1, "get at": 1,
  "run into": 1, "run over": 1, "run by": 1, "run after": 1, "run through": 1,
  "turn in": 1, "turn on": 1, "turn over": 1, "turn to": 1,
  "put on": 1, "put in": 1, "put through": 1,
  "call on": 1, "call for": 1, "call in": 1,
  "ask for": 1, "care for": 1, "wait for": 1, "listen to": 1, "belong to": 1,
  "lead to": 1, "refer to": 1, "speak to": 1, "talk to": 1, "talk about": 1,
  "depend on": 1, "rely on": 1, "deal with": 1, "agree with": 1, "consist of": 1,
  "think of": 1, "think about": 1, "hear of": 1, "hear about": 1, "hear from": 1,
  "dream of": 1, "dream about": 1, "result in": 1, "result from": 1,
  "believe in": 1, "arrive at": 1, "arrive in": 1, "pay for": 1,
  "account for": 1, "apply for": 1, "approve of": 1, "break into": 1, "break through": 1,
  "work on": 1, "live on": 1, "live with": 1, "stand for": 1, "stand by": 1, "stick to": 1,
  "worry about": 1, "write about": 1, "settle for": 1, "settle in": 1
};

function phrasalBases(word) {
  var low = String(word || "").toLowerCase();
  var forms = [low];
  if (/ing$/.test(low) && low.length > 5) forms.push(low.slice(0, -3), low.slice(0, -3) + "e");
  if (/ied$/.test(low)) forms.push(low.slice(0, -3) + "y");
  else if (/ed$/.test(low) && low.length > 4) forms.push(low.slice(0, -2), low.slice(0, -1));
  else if (/s$/.test(low) && !/ss$/.test(low) && low.length > 3) forms.push(low.slice(0, -1));
  return forms;
}

function isPhrasalParticle(verb, particle) {
  var bases = phrasalBases(verb);
  var tail = String(particle || "").toLowerCase();
  for (var i = 0; i < bases.length; i += 1) {
    if (PHRASAL_VERBS[bases[i] + " " + tail]) return true;
  }
  return false;
}

function slashSentenceCompute(sentence) {
  var tokens = [];
  var re = /[A-Za-z]+(?:['’][A-Za-z]+)?|\d+|[—–]|[^\s]/g;
  var text = String(sentence || "").replace(/\s*\/\/+\s*/g, " ").replace(/\s+\/\s+/g, " ").replace(/\s+/g, " ").trim();
  var match;
  while ((match = re.exec(text))) tokens.push(match[0]);
  var wordIndexes = [];
  tokens.forEach(function (token, index) {
    if (/^[A-Za-z0-9]/.test(token)) wordIndexes.push(index);
  });
  var words = wordIndexes.map(function (index) { return tokens[index]; });
  if (words.length < 4) return text;
  var breakAt = {};
  var infinitiveBreak = {};
  var last = 0;
  function mark(wordPos, loose) {
    var gap = wordPos - last;
    if (loose ? gap < 1 : gap < 3) return;
    if (words.length - wordPos < 2) return;
    breakAt[wordIndexes[wordPos]] = true;
    last = wordPos;
  }
  function gapBefore(wordPos) {
    var start = wordPos === 0 ? 0 : wordIndexes[wordPos - 1] + 1;
    return tokens.slice(start, wordIndexes[wordPos]).join("");
  }
  function openDash(wordPos) {
    var count = 0;
    var parenDepth = 0;
    for (var index = 0; index < wordIndexes[wordPos]; index += 1) {
      if (tokens[index] === "—" || tokens[index] === "–") count += 1;
      else if (tokens[index] === "(" || tokens[index] === "[") parenDepth += 1;
      else if ((tokens[index] === ")" || tokens[index] === "]") && parenDepth > 0) parenDepth -= 1;
    }
    return count % 2 === 1 || parenDepth > 0;
  }
  var subord = /^(when|if|although|though|because|while|whereas|unless|until|since|whether)$/i;
  var subject = /^(i|you|we|they|he|she|it|this|there|readers|people|one)$/i;
  var verbish = /^(can|could|will|would|may|might|must|should|is|are|was|were|am|be|have|has|had|do|does|did|read|learn|improve|make|get|take|see|know|think|want|need|use|find|give|tell|become|seem|keep|let|begin|treat|perform|performs|establish|miss|notice|enter|appear|appears|gather|gathers|tell|tells|rush)$/i;
  function looksVerb(word) {
    return verbish.test(word) || (word.length > 4 && /(?:ed|ing|s)$/i.test(word));
  }
  var coordinator = /^(and|but|or|nor|yet|so)$/i;
  var relative = /^(who|whom|whose|which)$/i;
  var prep = /^(in|on|at|to|with|from|by|for|of|about|through|over|under|between|after|before|into|onto|upon|without|within|during|against|among|across|around|behind|beyond|toward|towards|until|till|since|despite|except|near|above|below|beside|besides|inside|outside|along|via|as)$/i;
  var idiomPrep = {
    "spite of": 1, "front of": 1, "terms of": 1, "case of": 1, "because of": 1,
    "instead of": 1, "out of": 1, "lot of": 1, "lots of": 1, "kind of": 1, "sort of": 1,
    "means of": 1, "behalf of": 1, "top of": 1, "course of": 1, "order to": 1,
    "addition to": 1, "relation to": 1, "response to": 1, "according to": 1,
    "due to": 1, "next to": 1, "prior to": 1, "thanks to": 1, "owing to": 1,
    "such as": 1, "well as": 1, "soon as": 1, "long as": 1, "search of": 1
  };
  function idiomHoldsPrep(wordPos) {
    var word = words[wordPos].toLowerCase();
    var prev1 = (words[wordPos - 1] || "").toLowerCase();
    var prev2 = (words[wordPos - 2] || "").toLowerCase();
    return !!(idiomPrep[prev1 + " " + word] || idiomPrep[prev2 + " " + prev1 + " " + word]);
  }
  function isInfinitiveTo(wordPos) {
    if (!/^to$/i.test(words[wordPos])) return false;
    var next = words[wordPos + 1] || "";
    if (!/^[A-Za-z]/.test(next)) return false;
    if (/^(the|a|an|this|that|these|those|my|your|his|her|our|their|its|some|any|every|each|no|him|them|us|me|whom|which|whose|what|who|where|when|why|how)$/i.test(next)) return false;
    if (/^[A-Z]/.test(next)) return false;
    if (prep.test(next) || coordinator.test(next) || relative.test(next)) return false;
    return true;
  }
  function isContentVerb(word) {
    var low = String(word || "");
    if (/^(am|is|are|was|were|be|been|being|do|does|did|can|could|will|would|may|might|must|should|shall|not|never|literary|opening|demanding|cracked|repeated|unexpected|unopened|interesting|following|according|nothing|something|everything|during|reading|meaning)$/i.test(low)) return false;
    if (/^(have|has|had)$/i.test(low)) return true;
    if (looksVerb(low)) return true;
    return /^(go|went|come|came|eat|ate|make|made|see|saw|know|knew|get|got|take|took|want|need|give|gave|tell|told|think|thought|say|said|treat|leave|left|walk|walked|figure|figured|find|found|wait|learn|learned|improve|perform|performs|establish|notice|enter|appear|appears|gather|gathers|rush|miss|stop|stopped|arrive|arrived|stay|stayed|nod|nodded)$/i.test(low);
  }
  function isBareObject(wordPos) {
    if (wordPos < 2 || words.length - wordPos < 2) return false;
    if (!/^(the|a|an|this|that|these|those|some|any|every|each|no|my|your|his|her|our|their|its|another)$/i.test(words[wordPos])) return false;
    var prev = words[wordPos - 1];
    if (prep.test(prev) || coordinator.test(prev) || relative.test(prev)) return false;
    if (!isContentVerb(prev)) return false;
    if (wordPos - last < 3) return false;
    for (var k = wordPos + 1; k < words.length && k < wordPos + 3; k += 1) {
      if (k === clauseSubject || coordinator.test(words[k])) return false;
      if (prep.test(words[k]) && !isInfinitiveTo(k) && !idiomHoldsPrep(k)) return false;
    }
    return true;
  }
  function markPrep(wordPos) {
    if (wordPos < 1 || words.length - wordPos < 2) return;
    if (/^at$/i.test(words[wordPos]) && /^least$/i.test(words[wordPos + 1] || "")) return;
    if (wordPos - last < 2) return;
    if (isInfinitiveTo(wordPos) || idiomHoldsPrep(wordPos)) return;
    if (isPhrasalParticle(words[wordPos - 1], words[wordPos])) return;
    breakAt[wordIndexes[wordPos]] = true;
    last = wordPos;
  }
  var participlePrep = {
    "coupled with": 1, "combined with": 1, "associated with": 1, "paired with": 1,
    "equipped with": 1, "compared with": 1, "compared to": 1, "linked to": 1,
    "related to": 1, "connected to": 1, "accompanied by": 1, "followed by": 1,
    "driven by": 1, "caused by": 1, "supported by": 1, "backed by": 1,
    "based on": 1, "rooted in": 1, "grounded in": 1, "resulting in": 1,
    "stemming from": 1, "derived from": 1, "known as": 1, "referred to": 1
  };
  function isParticipleModifierStart(wordPos) {
    var w1 = (words[wordPos] || "").toLowerCase();
    var w2 = (words[wordPos + 1] || "").toLowerCase();
    return Boolean(participlePrep[w1 + " " + w2]);
  }
  function isFiniteVerb(word, afterHead) {
    var low = String(word || "");
    if (/^(am|is|are|was|were|be|been|being|do|does|did|can|could|will|would|may|might|must|should|shall|have|has|had)$/i.test(low)) return true;
    if (/^(make|makes|made|help|helps|helped|allow|allows|allowed|offer|offers|offered|provide|provides|provided|create|creates|created|show|shows|showed|bring|brings|brought|lead|leads|led|cause|causes|caused|require|requires|required|include|includes|included|involve|involves|involved|suggest|suggests|suggested|mean|means|meant|seem|seems|seemed|appear|appears|appeared|remain|remains|remained|become|becomes|became|enable|enables|enabled|give|gives|gave|take|takes|took|say|says|said|go|goes|went|come|comes|came|see|sees|saw|know|knows|knew|get|gets|got|want|wants|need|needs|tell|tells|told|think|thinks|thought|find|finds|found|keep|keeps|kept|let|lets|begin|begins|began|leave|leaves|left|use|uses|call|calls|called|work|works|worked|play|plays|played|try|tries|tried|start|starts|started|stop|stops|stopped|turn|turns|turned|run|runs|ran|put|puts|set|sets|ask|asks|asked|figure|figures|figured|read|reads|eat|eats|ate|treat|treats|treated|perform|performs|establish|establishes|notice|notices|enter|enters|gather|gathers|rush|rushes|miss|misses|boost|boosts|boosted|generate|generates|generated|attract|attracts|attracted|promote|promotes|promoted|enhance|enhances|enhanced|encourage|encourages|encouraged|contribute|contributes|contributed|drive|drives|drove|represent|represents|represented)$/i.test(low)) return true;
    if (afterHead && /ed$/i.test(low) && low.length > 4 && !/^(unexpected|unopened|repeated|interested|supposed|alleged|complicated|limited|related|dedicated|sophisticated|cultivated|inbound|high-profile)$/i.test(low)) return true;
    return false;
  }
  function isPrepModifier(word) {
    return /^(the|a|an|this|that|these|those|my|your|his|her|our|their|its|some|any|every|each|no|another|both|few|many|much|several|such|own|very|really|more|most|quite|rather|too|so|not|only|just|other|same|first|second|next|last|new|old|good|bad|great|little|small|large|high|low|long|short|early|late|young|main|public|social|political|cultural|economic|local|global|human|real|true|possible|potential|inbound|outbound|domestic|foreign|high-profile|low-profile|significant|substantial|rapid|steady|growing|increasing|rising|important|different|various|certain|similar|special|general|common|major|modern|recent|current|natural|national|international|personal|private|official|original|final|single|simple|clear|full|free|open|whole|entire|best|better|worst|big|huge|key|mere|concrete|quiet|close|attractive)$/i.test(word);
  }
  function idiomObjectStart(prepPos) {
    var a = (words[prepPos] || "").toLowerCase();
    var b = (words[prepPos + 1] || "").toLowerCase();
    var c = (words[prepPos + 2] || "").toLowerCase();
    if ((a === "in" || a === "on" || a === "at" || a === "by" || a === "for") && idiomPrep[b + " " + c]) return prepPos + 3;
    if (idiomPrep[a + " " + b]) return prepPos + 2;
    return prepPos + 1;
  }
  function markAfterPrepObject(prepPos) {
    if (isInfinitiveTo(prepPos)) return;
    if (/^at$/i.test(words[prepPos]) && /^least$/i.test(words[prepPos + 1] || "")) return;
    if (prepPos > 0 && isPhrasalParticle(words[prepPos - 1], words[prepPos])) return;
    var i = idiomObjectStart(prepPos);
    var sawHead = false;
    var endedOnPronoun = false;
    var objPronoun = /^(me|you|him|her|it|us|them|myself|yourself|himself|herself|itself|ourselves|themselves|whom)$/i;
    while (i < words.length) {
      var word = words[i];
      if (!sawHead && objPronoun.test(word)) {
        sawHead = true;
        endedOnPronoun = true;
        i += 1;
        break;
      }
      if (isFiniteVerb(word, sawHead)) break;
      if (sawHead && /^(i|you|we|they|he|she)$/i.test(word)) break;
      if (sawHead && /^(the|a|an|this|that|these|those)$/i.test(word)) break;
      if (sawHead && coordinator.test(word) && /^(and|or)$/i.test(word)) {
        var k = i + 1;
        var found = false;
        while (k < words.length && !isFiniteVerb(words[k], true)) {
          if (prep.test(words[k]) && !idiomHoldsPrep(k) && !isInfinitiveTo(k)) break;
          if (coordinator.test(words[k]) || relative.test(words[k]) || subord.test(words[k])) break;
          if (!isPrepModifier(words[k])) found = true;
          k += 1;
          if (found) break;
        }
        if (!found) break;
        sawHead = true;
        i = k;
        continue;
      }
      if (sawHead && prep.test(word) && !isInfinitiveTo(i) && !idiomHoldsPrep(i)) break;
      if (sawHead && (relative.test(word) || subord.test(word))) break;
      if (isPrepModifier(word)) {
        i += 1;
        continue;
      }
      if (!/^[A-Za-z0-9]/.test(word) || coordinator.test(word) || relative.test(word) || subord.test(word) || prep.test(word)) break;
      sawHead = true;
      i += 1;
    }
    if (!sawHead || i >= words.length) return;
    var boundary = isFiniteVerb(words[i], true)
      || /^(the|a|an|this|that|these|those)$/i.test(words[i])
      || (endedOnPronoun && !coordinator.test(words[i]) && !prep.test(words[i]) && !relative.test(words[i]) && !subord.test(words[i]) && /^[A-Za-z0-9]/.test(words[i]));
    if (!boundary) return;
    if (i - last < 1) return;
    breakAt[wordIndexes[i]] = true;
    last = i;
  }
  function markAfterInfinitive(toPos) {
    var verb = words[toPos + 1] || "";
    var nextPos = toPos + 2;
    if (!verb || nextPos >= words.length || words.length - nextPos < 2) return;
    if (/^(be|been|being|am|is|are|was|were)$/i.test(verb)) return;
    if (nextPos - last < 2) return;
    infinitiveBreak[wordIndexes[nextPos]] = true;
    breakAt[wordIndexes[nextPos]] = true;
    last = nextPos;
  }
  function tryMarkParentheticalList(wordPos) {
    var tokIdx = wordIndexes[wordPos];
    if (tokIdx < 1 || tokens[tokIdx - 1] !== "(") return false;
    var depthBefore = 0;
    for (var p = 0; p < tokIdx - 1; p += 1) {
      if (tokens[p] === "(" || tokens[p] === "[") depthBefore += 1;
      else if ((tokens[p] === ")" || tokens[p] === "]") && depthBefore > 0) depthBefore -= 1;
    }
    if (depthBefore !== 0) return false;
    var closeIdx = -1;
    var innerCommas = 0;
    var innerWords = 0;
    for (var q = tokIdx; q < tokens.length; q += 1) {
      if (tokens[q] === ")") {
        closeIdx = q;
        break;
      }
      if (tokens[q] === ",") innerCommas += 1;
      if (/^[A-Za-z0-9]/.test(tokens[q])) innerWords += 1;
    }
    if (closeIdx < 0 || innerCommas < 1 || innerWords < 2) return false;
    if (wordPos - last < 3) return false;
    breakAt[tokIdx - 1] = true;
    last = wordPos;
    return true;
  }
  var contrastPhrase = {
    "rather than": 1, "instead of": 1, "as well": 1, "such as": 1, "not only": 1, "but also": 1
  };
  var presentParticipleHead = /^(supporting|creating|providing|enabling|allowing|leading|causing|resulting|offering|producing|generating|reflecting|revealing|showing|demonstrating|highlighting|shaping|transforming|promoting|encouraging|requiring|involving|including|combining|connecting|linking|driving|using|making|taking|giving|bringing|keeping|leaving|holding|forming|building|developing)$/i;
  if (isInfinitiveTo(0)) markAfterInfinitive(0);
  else if (prep.test(words[0])) markAfterPrepObject(0);
  var clauseSubject = -1;
  if (subord.test(words[0])) {
    for (var i = 3; i < words.length - 1; i += 1) {
      if (subject.test(words[i]) && (looksVerb(words[i + 1]) || (words[i + 2] && looksVerb(words[i + 2])))) {
        clauseSubject = i;
        break;
      }
    }
  }
  for (var j = 1; j < words.length; j += 1) {
    var gap = gapBefore(j);
    if (/[—–]/.test(gap)) {
      mark(j);
      continue;
    }
    if (tryMarkParentheticalList(j)) continue;
    if (openDash(j)) continue;
    if (j === clauseSubject) {
      mark(j);
      continue;
    }
    var word = words[j];
    if (isParticipleModifierStart(j)) {
      mark(j, true);
      markAfterPrepObject(j + 1);
      j += 1;
      continue;
    }
    var wLow = word.toLowerCase();
    var wNext1 = (words[j + 1] || "").toLowerCase();
    var wNext2 = (words[j + 2] || "").toLowerCase();
    if ((wLow === "in" && wNext1 === "order" && wNext2 === "to") || (wLow === "so" && wNext1 === "as" && wNext2 === "to")) {
      mark(j, true);
      var afterPurposeObj = j + 4;
      if (afterPurposeObj < words.length && words.length - afterPurposeObj >= 4) {
        breakAt[wordIndexes[afterPurposeObj]] = true;
        last = afterPurposeObj;
        j += 3;
      } else {
        j += 2;
      }
      continue;
    }
    if (contrastPhrase[wLow + " " + wNext1]) {
      mark(j, true);
      j += 1;
      continue;
    }
    if (presentParticipleHead.test(word) && j - last >= 3 && words.length - j >= 2) {
      var prevWord = (words[j - 1] || "").toLowerCase();
      if (!/^(am|is|are|was|were|be|been|being|by|of|for|in|on|without|after|before|while|when|a|an|the|this|that|these|those|my|your|his|her|our|their|its)$/i.test(prevWord)) {
        mark(j, true);
        continue;
      }
    }
    if (relative.test(word)) mark(j, true);
    else if (coordinator.test(word)) mark(j);
    else if (/^that$/i.test(word)) {
      var prev = words[j - 1];
      if (!/^(so|of|after|before|in|on|at|for|with|from|by|to|a|an|the|this)$/i.test(prev)) mark(j);
    } else if (isInfinitiveTo(j)) {
      if (!idiomHoldsPrep(j)) mark(j);
      if (!idiomHoldsPrep(j)) markAfterInfinitive(j);
    } else if (isBareObject(j)) mark(j);
    else if (prep.test(word)) {
      markPrep(j);
      if (!(wLow === "in" && wNext1 === "order" && wNext2 === "to")) markAfterPrepObject(j);
    }
  }
  var hasBreak = false;
  for (var key in breakAt) {
    if (breakAt[key]) hasBreak = true;
  }
  if (!hasBreak) return text;
  var out = "";
  tokens.forEach(function (token, index) {
    if (token === "—" || token === "–") {
      var nextWord = -1;
      for (var n = index + 1; n < tokens.length; n += 1) {
        if (/^[A-Za-z0-9]/.test(tokens[n])) {
          nextWord = n;
          break;
        }
      }
      if (nextWord >= 0 && breakAt[nextWord]) return;
    }
    if (token === ",") {
      var ahead = index + 1;
      while (ahead < tokens.length && !/^[A-Za-z0-9]/.test(tokens[ahead])) ahead += 1;
      if (ahead < tokens.length && infinitiveBreak[ahead]) return;
    }
    var isWord = /^[A-Za-z0-9]/.test(token);
    if (breakAt[index]) out += " / ";
    else if (out && !/\/ $/.test(out) && token !== "-" && !/-$/.test(out) && !/[([]$/.test(out) && (isWord || !/^[,.!?;:)\]]$/.test(token))) out += " ";
    out += token;
  });
  return out.replace(/\s+\/\s+/g, " / ").replace(/\s+([,.!?;:])/g, "$1").replace(/[ ]{2,}/g, " ").trim();
}

function slashSentence(sentence) {
  var key = String(sentence || "").trim();
  if (slashMemo.has(key)) return slashMemo.get(key);
  return remember(slashMemo, key, slashSentenceCompute(key));
}

function chunkPartsCompute(sentence) {
  var text = String(sentence || "").trim();
  if (!text) return [];
  var parts = slashSentence(text).split(/\s+\/\s+/).map(function (part) {
    return part.trim();
  }).filter(Boolean);
  return parts.length ? parts : [text];
}

function chunkParts(sentence) {
  var key = String(sentence || "").trim();
  if (chunkMemo.has(key)) return chunkMemo.get(key);
  return remember(chunkMemo, key, chunkPartsCompute(key));
}

function slashChunks(text) {
  var raw = String(text || "").trim();
  if (!raw) return "";
  return segmentSentences(raw).map(function (sentence) {
    return chunkParts(sentence).join(" / ");
  }).filter(Boolean).join(" ");
}

function slashMarkup(textOrParts, withStop) {
  var pieces = Array.isArray(textOrParts) ? textOrParts.slice() : String(textOrParts || "").split(/\s+\/\s+/);
  pieces = pieces.map(function (piece) { return String(piece || "").trim(); }).filter(Boolean);
  if (!pieces.length) return "";
  var html = pieces.map(function (piece) {
    return textBlock(piece);
  }).join(' <span class="slash-mark">/</span> ');
  if (withStop) html += ' <span class="stop-mark">//</span>';
  return html;
}

function chunkWordCount(text) {
  var words = String(text || "").match(/[A-Za-z0-9]+(?:['’][A-Za-z0-9]+)*/g);
  return words && words.length ? words.length : 1;
}

function splitByWeights(text, weights) {
  var raw = String(text || "").replace(/\s+/g, " ").trim();
  var count = weights.length;
  if (!raw || !count) return [];
  if (count === 1) return [raw];
  var tokens = raw.split(" ").filter(Boolean);
  var byWord = tokens.length >= count;
  var units = byWord ? tokens : raw.split("");
  var total = weights.reduce(function (sum, weight) { return sum + (weight || 1); }, 0) || count;
  var chunks = [];
  var cursor = 0;
  weights.forEach(function (weight, index) {
    var remain = count - index - 1;
    if (index === count - 1) {
      chunks.push(units.slice(cursor).join(byWord ? " " : ""));
      return;
    }
    var take = Math.round(units.length * ((weight || 1) / total));
    if (take < 1) take = 1;
    var maxTake = units.length - cursor - remain;
    if (take > maxTake) take = maxTake;
    if (take < 1) take = 1;
    chunks.push(units.slice(cursor, cursor + take).join(byWord ? " " : ""));
    cursor += take;
  });
  return chunks;
}

var LEXICAL_POSTPROCESS_RULES = [
  [/\b안에\s+방문객/g, "해외 유입 방문객"],
  [/\b안으로\s+방문객/g, "해외 유입 방문객"],
  [/인바운드\s+방문객\s*수/g, "해외 유입 방문객 수"],
  [/높은\s+프로필(?:의)?/g, "주목도 높은"],
  [/고프로필(?:의)?/g, "주목도 높은"],
  [/짝지어진\s+/g, "맞물려 "],
  [/결합된\s+함께/g, "맞물려"],
  [/(?:^|\s)&\s*/g, " 및 "]
];

function postprocessKorChunk(engChunk, korChunk) {
  var text = String(korChunk == null ? "" : korChunk)
    .replace(/\s*\/\/+\s*/g, " ")
    .replace(/\s+\/\s+/g, " ")
    .trim();
  if (!text) return "";
  LEXICAL_POSTPROCESS_RULES.forEach(function (rule) {
    text = text.replace(rule[0], rule[1]);
  });
  var engLow = String(engChunk || "").toLowerCase();
  if (engLow.indexOf("inbound") >= 0 && (text.indexOf("안에") >= 0 || text.indexOf("내부") >= 0)) {
    text = text.replace(/안에/g, "해외 유입").replace(/내부의/g, "해외 유입").replace(/내부/g, "해외 유입");
  }
  if (engLow.indexOf("high-profile") >= 0 || engLow.indexOf("high profile") >= 0) {
    text = text.replace(/높은\s*프로필/g, "주목도 높은").replace(/높은\s*인지도/g, "주목도 높은");
  }
  if (engLow.indexOf("coupled with") >= 0 && (text.indexOf("연결된") >= 0 || text.indexOf("짝지어진") >= 0)) {
    text = text.replace(/연결된/g, "맞물려").replace(/짝지어진/g, "맞물려");
  }
  return text.replace(/\s+/g, " ").trim();
}

function sentenceMappedChunks(sentence, engChunks) {
  var list = asArray(engChunks);
  if (!list.length) return [];
  var direct = list.map(function (chunk, idx) {
    var words = contentTokens(analyze(chunk));
    var prevChunk = idx > 0 ? String(list[idx - 1] || "") : "";
    var nextChunk = idx + 1 < list.length ? String(list[idx + 1] || "") : "";
    if (words[0] && words[0].key === "and" && /^\s*to\b/i.test(prevChunk)) {
      var tailWords = words.slice(1);
      var tailAdv = [];
      var tailNpTokens = [];
      tailWords.forEach(function (tok) {
        if (tok.pos === "adv" || tok.pos === "disc") {
          if (tok.ko) tailAdv.push(tok.ko);
        } else {
          tailNpTokens.push(tok);
        }
      });
      var tailNp = renderNP(tailNpTokens);
      if (tailNp) {
        var tailParticle = particleFor("to", tailNp);
        var marked = attachParticle(tailNp, tailParticle === "에게" && tailAdv.indexOf("마찬가지로") >= 0 ? "에게도" : tailParticle);
        return postprocessKorChunk(chunk, sanitizeKoreanChunk(["그리고", marked].concat(tailAdv).join(" ")));
      }
    }
    if (/^\s*in\b/i.test(chunk) && /\b(increase|growth|rise|decline|drop|fall|change|shift|surge|expansion|reduction|improvement)\b/i.test(prevChunk)) {
      var inBody = renderNP(words.slice(1));
      if (inBody) {
        var genitive = /^\s*(coupled|combined|associated|paired|linked|accompanied|driven|followed)\b/i.test(nextChunk)
          ? inBody + "에서의"
          : inBody + "의";
        return postprocessKorChunk(chunk, sanitizeKoreanChunk(genitive));
      }
    }
    return postprocessKorChunk(chunk, sanitizeKoreanChunk(koreanChunk(chunk)));
  });
  if (direct.every(isValidKoreanChunk)) return direct;
  var whole = sanitizeKoreanChunk(koreanChunk(sentence));
  if (!/[가-힣]/.test(whole)) return direct;
  var mapped = splitByWeights(whole, list.map(chunkWordCount));
  while (mapped.length < list.length) mapped.push("");
  return list.map(function (chunk, idx) {
    if (isValidKoreanChunk(direct[idx])) return direct[idx];
    var candidate = postprocessKorChunk(chunk, sanitizeKoreanChunk(mapped[idx] || ""));
    return isValidKoreanChunk(candidate) ? candidate : (direct[idx] || candidate);
  });
}

function modelKoreanList(item) {
  var provided = asArray(item && item.literal_chunks);
  if (!provided.length) provided = asArray(item && item.literalChunks);
  if (!provided.length) provided = asArray(item && item.korChunks);
  if (!provided.length && Array.isArray(item && item.literal)) provided = item.literal;
  return provided;
}

function chunkKey(text) {
  return String(text || "")
    .replace(/\s*\/\/+\s*/g, " ")
    .replace(/^\s*\/+\s*|\s*\/+\s*$/g, "")
    .replace(/\s+\/\s+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function sameChunkText(left, right) {
  if (!left || !right || left.length !== right.length) return false;
  for (var i = 0; i < left.length; i += 1) {
    if (chunkKey(left[i]) !== chunkKey(right[i])) return false;
  }
  return true;
}

function chunkIsAlignedKorean(text) {
  var value = String(text || "").trim();
  if (!/[가-힣]/.test(value)) return false;
  var words = value.match(/[A-Za-z]+(?:['’][A-Za-z]+)*/g) || [];
  return words.every(keepLatinToken);
}

function validateChunkPair(engChunks, korChunks) {
  var engLength = engChunks.length;
  var korLength = korChunks.length;
  var matched = engLength === korLength;
  if (!matched) {
    console.warn("청크 길이 불일치", "engChunks", engLength, "korChunks", korLength);
  }
  console.log("Eng Chunks:", engChunks, "Kor Chunks:", korChunks);
  return matched;
}

function alignLiteralChunks(english, literals, sentence) {
  var engChunks = asArray(english).map(chunkKey).filter(Boolean);
  var korChunks = asArray(literals).map(function (part) { return String(part || "").trim(); });
  validateChunkPair(engChunks, korChunks);
  var fitted = korChunks.slice(0, engChunks.length);
  while (fitted.length < engChunks.length) fitted.push("");
  if (fitted.length !== korChunks.length) {
    console.warn("청크 길이 보정", korChunks.length, "->", fitted.length);
  }
  fitted = fitted.map(function (part) {
    var candidate = sanitizeKoreanChunk(part);
    return /[가-힣]/.test(candidate) ? candidate : "";
  });
  if (engChunks.length && !fitted.some(function (part) { return /[가-힣]/.test(part); })) {
    console.warn("문장 단위 보정", sentence || engChunks.join(" "));
    fitted = sentenceMappedChunks(sentence || engChunks.join(" "), engChunks);
  }
  console.log("청크 매칭", engChunks.length + "개", fitted.map(function (part, index) {
    return (index + 1) + ". " + engChunks[index] + " => " + part;
  }));
  return fitted;
}

function realignKorChunks(canonical, modelEng, modelKor) {
  var eng = asArray(canonical).map(chunkKey).filter(Boolean);
  var sourceEng = asArray(modelEng).map(chunkKey).filter(Boolean);
  var sourceKor = asArray(modelKor).map(function (part) { return String(part || "").trim(); });
  if (!eng.length) return [];
  if (!sourceKor.length) return eng.map(function () { return ""; });
  if (sourceEng.length && sameChunkText(eng, sourceEng)) {
    var matched = sourceKor.slice(0, eng.length);
    while (matched.length < eng.length) matched.push("");
    return matched;
  }
  if (!sourceEng.length) {
    if (sourceKor.length === 1 && eng.length > 1) {
      return splitByWeights(sourceKor[0], eng.map(chunkWordCount));
    }
    var only = sourceKor.slice(0, eng.length);
    while (only.length < eng.length) only.push("");
    return only;
  }
  var owners = [];
  sourceEng.forEach(function (chunk, index) {
    var count = chunkWordCount(chunk);
    for (var n = 0; n < count; n += 1) owners.push(index);
  });
  var groups = {};
  var order = [];
  var cursor = 0;
  eng.forEach(function (chunk, index) {
    var weight = chunkWordCount(chunk);
    var owner = owners[Math.min(cursor, Math.max(owners.length - 1, 0))] || 0;
    if (!groups[owner]) {
      groups[owner] = [];
      order.push(owner);
    }
    groups[owner].push({ index: index, weight: weight });
    cursor += weight;
  });
  var out = eng.map(function () { return ""; });
  order.forEach(function (owner) {
    var members = groups[owner];
    var korean = sourceKor[owner] || "";
    if (members.length === 1) {
      out[members[0].index] = korean;
      return;
    }
    var pieces = splitByWeights(korean, members.map(function (member) { return member.weight; }));
    members.forEach(function (member, index) {
      out[member.index] = pieces[index] || "";
    });
  });
  return out;
}

function isValidKoreanChunk(text, engChunk) {
  var clean = String(text == null ? "" : text).trim();
  if (!clean || clean === "undefined" || clean === "null" || clean === "번역 대기 중") return false;
  if (!/[가-힣]/.test(clean)) return false;
  if (clean.indexOf("&") >= 0 || clean.indexOf("//") >= 0 || /(?:^|\s)[/|\\]+(?:\s|$)/.test(clean) || /^[^A-Za-z0-9가-힣]+$/.test(clean)) return false;
  if (/\b[A-Za-z]*[a-z][A-Za-z]{2,}\s+[A-Za-z]*[a-z][A-Za-z]{2,}\b/.test(clean)) return false;
  var stripped = clean.replace(/[.,!?;:"'“”‘’()\[\]\s]+/g, "");
  if (/^(을|를|이|가|은|는|의|에|로|와|과|도|만|외|그|그것|그것을|그것은|그것이|만든다|한다|이다|있다|없다|순서에서|순서로)$/.test(stripped)) return false;
  var engRaw = String(engChunk == null ? "" : engChunk).trim();
  if (engRaw) {
    var engWords = engRaw.match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g) || [];
    var korHangul = clean.match(/[가-힣]/g) || [];
    if (engWords.length >= 3 && korHangul.length < 2) return false;
    if (engWords.length >= 5 && korHangul.length < 4) return false;
    if (engWords.length >= 8 && korHangul.length < 7) return false;
    if (/\b(?:in\s+order\s+to|so\s+as\s+to)\b/i.test(engRaw) && clean.indexOf("순서") >= 0) return false;
    if (/\bhigh[- ]profile\b/i.test(engRaw) && clean.indexOf("높은 프로필") >= 0) return false;
    if (/\bcoupled\s+with\b/i.test(engRaw) && clean.indexOf("짝지어진") >= 0) return false;
    var parenMatches = engRaw.match(/\(([^)]+)\)/g) || [];
    for (var i = 0; i < parenMatches.length; i += 1) {
      var pContent = parenMatches[i].slice(1, -1);
      var pWords = pContent.match(/[A-Za-z]+/g) || [];
      if (pWords.length >= 2 && clean.indexOf("(") < 0 && korHangul.length < engWords.length * 2) return false;
      if (pContent.indexOf(",") >= 0) {
        var engCommas = (pContent.match(/,/g) || []).length;
        var korParenMatch = clean.match(/\(([^)]+)\)/);
        if (korParenMatch) {
          var korItems = korParenMatch[1].split(/[,·ㆍ/]|\s+및\s+|\s+와\s+|\s+과\s+/).map(function (b) { return b.trim(); }).filter(Boolean);
          if (korItems.length < engCommas + 1) return false;
        } else if (korHangul.length < (engCommas + 1) * 2) {
          return false;
        }
      }
    }
  }
  return true;
}

function fallbackKorChunk(engChunk, sentence, index, engChunks) {
  if (Array.isArray(engChunks) && engChunks.length > 1 && typeof index === "number") {
    var mapped = sentenceMappedChunks(sentence || engChunks.join(" "), engChunks);
    var candidate = sanitizeKoreanChunk(mapped[index] || "").replace(/(?:^|\s)&\s*/g, " 및 ").trim();
    if (isValidKoreanChunk(candidate, engChunk)) return candidate;
  }
  var direct = sanitizeKoreanChunk(koreanChunk(engChunk)).replace(/(?:^|\s)&\s*/g, " 및 ").trim();
  if (isValidKoreanChunk(direct, engChunk)) return direct;
  return direct && /[가-힣]/.test(direct) ? direct : "해석 확인 필요";
}

function korChunkOrWait(engChunk, korChunk, sentence, index, engChunks) {
  if (korChunk != null) {
    var text = postprocessKorChunk(engChunk, korChunk);
    if (isValidKoreanChunk(text, engChunk)) return text;
  }
  return fallbackKorChunk(engChunk, sentence, index, engChunks);
}

function alignKorToEng(engChunks, korList, fullKor, sentence) {
  var kor = asArray(korList).map(function (part, idx) {
    return postprocessKorChunk(engChunks[idx] || "", part);
  });
  if (kor.length !== engChunks.length) {
    console.warn("청크 길이 불일치", "engChunks", engChunks.length, "korChunks", kor.length);
    var whole = postprocessKorChunk(sentence || engChunks.join(" "), String(fullKor || "").trim() || (kor.length === 1 ? kor[0] : ""));
    if (whole && /[가-힣]/.test(whole) && engChunks.length > 1) {
      kor = splitByWeights(whole, engChunks.map(chunkWordCount));
    }
  }
  return engChunks.map(function (eng, index) {
    return korChunkOrWait(eng, index < kor.length ? kor[index] : undefined, sentence, index, engChunks);
  });
}

function bilingualChunks(item) {
  var original = String(item && item.original || "").replace(/\s*\/\/+\s*/g, " ").replace(/\s+\/\s+/g, " ").replace(/\s+/g, " ").trim();
  var engChunks = asArray(item && item.engChunks).map(chunkKey).filter(Boolean);
  if (!engChunks.length) engChunks = asArray(item && item.chunks).map(chunkKey).filter(Boolean);
  if (!engChunks.length && original) engChunks = chunkParts(original);
  if (!original && engChunks.length) original = engChunks.join(" ");
  var korSource = item && item.korChunks;
  if (!asArray(korSource).length) korSource = item && item.literal_chunks;
  var fullKor = item && (item.fullKor || item.full_kor || item.translation) || "";
  return { en: engChunks, ko: alignKorToEng(engChunks, korSource, fullKor, original) };
}

function literalViewHtml(item) {
  var pair = bilingualChunks(item);
  var html = '<p class="slash-line">' + slashMarkup(pair.en, true) + "</p>";
  if (pair.ko.some(function (part) { return String(part || "").trim(); })) {
    html += '<p class="slash-ko">' + slashMarkup(pair.ko, true) + "</p>";
  }
  return html;
}

function quoteCharKind(ch) {
  if (ch === "\"" || ch === "＂") return "either";
  if (ch === "“" || ch === "„" || ch === "«" || ch === "〝") return "open";
  if (ch === "”" || ch === "»" || ch === "〞") return "close";
  return "";
}

function pairedQuoteSpans(text) {
  var spans = [];
  var start = -1;
  var mode = "";
  for (var i = 0; i < text.length; i += 1) {
    var kind = quoteCharKind(text.charAt(i));
    if (!kind) continue;
    if (start < 0) {
      if (kind === "close") continue;
      start = i;
      mode = kind;
      continue;
    }
    if (mode === "open" && kind === "open") continue;
    if (kind === "close" || kind === "either") {
      spans.push([start, i]);
      start = -1;
      mode = "";
    }
  }
  return spans;
}

var ABBREVIATIONS = {
  mr: 1, mrs: 1, ms: 1, miss: 1, dr: 1, prof: 1, sr: 1, jr: 1,
  st: 1, rev: 1, gen: 1, col: 1, capt: 1, lt: 1, sgt: 1,
  hon: 1, esq: 1, fr: 1, br: 1, mx: 1, messrs: 1, mt: 1,
  gov: 1, pres: 1, sen: 1, rep: 1,
  etc: 1, eg: 1, ie: 1, vs: 1, viz: 1, cf: 1, al: 1,
  vol: 1, ch: 1, fig: 1, pp: 1, inc: 1, ltd: 1, co: 1,
  dept: 1, univ: 1, approx: 1, est: 1,
  phd: 1, md: 1, ba: 1, ma: 1, msc: 1, bsc: 1, llb: 1, ed: 1, dds: 1, rn: 1,
  jan: 1, feb: 1, mar: 1, apr: 1, jun: 1, jul: 1, aug: 1,
  sept: 1, sep: 1, oct: 1, nov: 1, dec: 1,
  am: 1, pm: 1
};

function isAbbreviationPeriod(raw, index) {
  var ch = raw.charAt(index);
  if (ch !== "." && ch !== "．" && ch !== "。") return false;
  var start = index;
  while (start > 0 && /[A-Za-z.]/.test(raw.charAt(start - 1))) start -= 1;
  var token = raw.slice(start, index);
  var folded = token.replace(/\./g, "").toLowerCase();
  if (!folded) return false;
  if (folded === "no") return /^\s*\d/.test(raw.slice(index + 1));
  if (ABBREVIATIONS[folded]) return true;
  var ahead = raw.slice(index + 1).match(/^[A-Za-z]+/);
  if (ahead && ABBREVIATIONS[(folded + ahead[0]).toLowerCase()]) return true;
  var letterStart = index;
  while (letterStart > 0 && /[A-Za-z]/.test(raw.charAt(letterStart - 1))) letterStart -= 1;
  var letter = raw.slice(letterStart, index);
  if (/^[A-Za-z]$/.test(letter)) {
    if (/^\s*[A-Za-z]\./.test(raw.slice(index + 1))) return true;
    if (/[A-Za-z]\.\s*$/.test(raw.slice(0, letterStart))) return true;
  }
  return false;
}

var SPEECH_VERBS = {
  say: 1, says: 1, said: 1, ask: 1, asks: 1, asked: 1,
  reply: 1, replies: 1, replied: 1, answer: 1, answers: 1, answered: 1,
  whisper: 1, whispers: 1, whispered: 1, shout: 1, shouts: 1, shouted: 1,
  cry: 1, cries: 1, cried: 1, mutter: 1, mutters: 1, muttered: 1,
  exclaim: 1, exclaims: 1, exclaimed: 1, murmur: 1, murmurs: 1, murmured: 1,
  yell: 1, yells: 1, yelled: 1, call: 1, calls: 1, called: 1,
  tell: 1, tells: 1, told: 1, add: 1, adds: 1, added: 1,
  continue: 1, continues: 1, continued: 1, begin: 1, begins: 1, began: 1,
  demand: 1, demands: 1, demanded: 1, explain: 1, explains: 1, explained: 1,
  announce: 1, announces: 1, announced: 1, repeat: 1, repeats: 1, repeated: 1,
  insist: 1, insists: 1, insisted: 1, plead: 1, pleads: 1, pleaded: 1,
  beg: 1, begs: 1, begged: 1, snap: 1, snaps: 1, snapped: 1,
  sigh: 1, sighs: 1, sighed: 1, gasp: 1, gasps: 1, gasped: 1,
  remark: 1, remarks: 1, remarked: 1, declare: 1, declares: 1, declared: 1,
  admit: 1, admits: 1, admitted: 1, suggest: 1, suggests: 1, suggested: 1,
  think: 1, thinks: 1, thought: 1, wonder: 1, wonders: 1, wondered: 1,
  warn: 1, warns: 1, warned: 1, offer: 1, offers: 1, offered: 1,
  inquire: 1, inquires: 1, inquired: 1, retort: 1, retorts: 1, retorted: 1,
  interrupt: 1, interrupts: 1, interrupted: 1, conclude: 1, concludes: 1, concluded: 1,
  scream: 1, screams: 1, screamed: 1, sob: 1, sobs: 1, sobbed: 1,
  laugh: 1, laughs: 1, laughed: 1, chuckle: 1, chuckles: 1, chuckled: 1
};

function isSpeechVerb(word) {
  return !!SPEECH_VERBS[String(word || "").toLowerCase()];
}

function isSpeaker(word) {
  var token = String(word || "").replace(/\.$/, "");
  if (/^(i|you|he|she|we|they|it)$/i.test(token)) return true;
  if (/^(mr|mrs|ms|miss|dr|prof|sir|lady|lord)$/i.test(token)) return true;
  return /^[A-Z][A-Za-z'’]+$/.test(word) && !isSpeechVerb(word);
}

function wordsAfter(raw, index, limit) {
  var words = [];
  var i = index;
  while (i < raw.length && words.length < limit) {
    while (i < raw.length && /[\s,;:]/.test(raw.charAt(i))) i += 1;
    if (i >= raw.length || !/[A-Za-z]/.test(raw.charAt(i))) break;
    var start = i;
    while (i < raw.length && /[A-Za-z'’]/.test(raw.charAt(i))) i += 1;
    var word = raw.slice(start, i);
    if ((raw.charAt(i) === "." || raw.charAt(i) === "．") && isAbbreviationPeriod(raw, i)) {
      word += ".";
      i += 1;
    }
    words.push(word);
  }
  return words;
}

function isDialogueAttribution(raw, index) {
  var words = wordsAfter(raw, index, 4);
  if (!words.length) return false;
  var first = words[0];
  var second = words[1];
  var third = words[2];
  if (isSpeechVerb(first) && isSpeaker(second)) return true;
  if (isSpeaker(first) && isSpeechVerb(second)) return true;
  if (isSpeaker(first) && second && !isSpeechVerb(second) && /^[a-z]+$/.test(second) && isSpeechVerb(third)) return true;
  if (/^(mr|mrs|ms|miss|dr|prof)\.?$/i.test(first) && isSpeaker(second) && isSpeechVerb(third)) return true;
  return false;
}

function isEndMark(ch) {
  return ch === "." || ch === "．" || ch === "。" || ch === "!" || ch === "?" || ch === "！" || ch === "？" || ch === "…";
}

function segmentSentencesCompute(text) {
  var raw = String(text || "").replace(/\s+/g, " ").trim();
  if (!raw) return [];
  var spans = pairedQuoteSpans(raw);
  var sentences = [];
  var current = "";
  function insideQuote(index) {
    for (var s = 0; s < spans.length; s += 1) {
      if (index > spans[s][0] && index < spans[s][1]) return true;
    }
    return false;
  }
  function isBoundary(index) {
    var ch = raw.charAt(index);
    if (!isEndMark(ch) || insideQuote(index)) return false;
    if ((ch === "." || ch === "．" || ch === "。") && (raw.charAt(index + 1) === "." || raw.charAt(index + 1) === "．" || raw.charAt(index + 1) === "…")) return false;
    if ((ch === "." || ch === "．") && /\d/.test(raw.charAt(index - 1)) && /\d/.test(raw.charAt(index + 1))) return false;
    if (isAbbreviationPeriod(raw, index)) return false;
    var next = index + 1;
    while (next < raw.length && /["”»〞＂')\]]/.test(raw.charAt(next))) next += 1;
    if (next >= raw.length) return true;
    var follower = raw.charAt(next);
    return /\s/.test(follower) || /[A-Z]/.test(follower);
  }
  function quoteEdgeBoundary(index) {
    var isCloser = false;
    for (var s = 0; s < spans.length; s += 1) {
      if (spans[s][1] === index) isCloser = true;
    }
    if (!isCloser) return false;
    var next = index + 1;
    while (next < raw.length && /[\s—–-]/.test(raw.charAt(next))) next += 1;
    if (next >= raw.length) return false;
    var kind = quoteCharKind(raw.charAt(next));
    if (kind === "open" || kind === "either") return true;
    if (!/[A-Za-z]/.test(raw.charAt(next))) return false;
    return !isDialogueAttribution(raw, next);
  }
  for (var i = 0; i < raw.length; i += 1) {
    current += raw.charAt(i);
    if (!isBoundary(i) && !quoteEdgeBoundary(i)) continue;
    var sentence = current.trim();
    if (sentence) sentences.push(sentence);
    current = "";
  }
  var tail = current.trim();
  if (tail) {
    if (!/[.!?…．。！？]["”»〞＂')\]]*$/.test(tail) && !/["”»〞＂]$/.test(tail)) tail += ".";
    sentences.push(tail);
  }
  return sentences;
}

function segmentSentences(text) {
  var key = String(text || "");
  if (sentenceMemo.has(key)) return sentenceMemo.get(key);
  return remember(sentenceMemo, key, segmentSentencesCompute(key));
}

function translateRows(data) {
  var source = asArray(data && data.sentences);
  if (!source.length && data && (data.engChunks || data.korChunks)) source = [data];
  if (!source.length) source = asArray(data && data.paragraphs);
  var rows = [];
  source.forEach(function (item) {
    if (!item || typeof item !== "object") return;
    var engChunks = asArray(item.engChunks);
    if (!engChunks.length) engChunks = asArray(item.chunks);
    var korChunks = asArray(item.korChunks);
    if (!korChunks.length) korChunks = asArray(item.literal_chunks);
    if (engChunks.length) {
      rows.push({
        original: String(item.original || engChunks.join(" ")),
        engChunks: engChunks,
        korChunks: korChunks,
        chunks: engChunks,
        literal_chunks: korChunks
      });
      return;
    }
    var originals = segmentSentences(item.original);
    if (!originals.length) {
      var fallback = String(item.original || "").replace(/\s+/g, " ").trim();
      if (fallback) originals = [fallback];
    }
    originals.forEach(function (sentence) {
      rows.push({ original: sentence, engChunks: [], korChunks: [], chunks: [], literal_chunks: [] });
    });
  });
  return rows;
}

function renderTranslate(data) {
  var sentences = translateRows(data);
  if (!sentences.length) return '<p class="empty-note">나눌 문장이 없습니다. 온점으로 끝나는 문장을 넣어 주세요.</p>';
  return '<div class="sentence-list">' + sentences.map(function (item, index) {
    return ''
      + '<article class="sentence-card">'
      + '<p class="sheet-no serif">' + String(index + 1).padStart(2, "0") + "</p>"
      + literalViewHtml(item)
      + "</article>";
  }).join("") + "</div>";
}

function isSingleSummarySentence(text) {
  return /^[^.!?\n。]+[.]$/.test(String(text || "").trim());
}

function toSingleSentence(text) {
  var raw = String(text || "").replace(/```+/g, " ");
  raw = raw.split(/[\r\n]+/).map(function (line) {
    return line.replace(/^\s*(?:[-*•∙·]|[0-9]+[.)]|[①-⑩])\s*/, "").trim();
  }).filter(Boolean).join(" ");
  raw = raw.replace(/\s+/g, " ").trim().replace(/^["'“”]+|["'“”]+$/g, "");
  if (!raw) return "";
  var matched = raw.match(/^([^.]+)[.]/);
  var sentence = matched ? matched[1] : raw.split(/[!?。]/)[0];
  sentence = String(sentence || "").replace(/\s+/g, " ").trim().replace(/^["'“”]+|["'“”]+$/g, "");
  if (!sentence || !/^[^.!?\n。]+$/.test(sentence)) return "";
  sentence += ".";
  return isSingleSummarySentence(sentence) ? sentence : "";
}

function normalizeSummaryPayload(data) {
  var next = data && typeof data === "object" ? data : {};
  var sentence = toSingleSentence(next.summary || next.gist || "");
  if (!sentence) sentence = toSingleSentence(next.gist || "");
  next.summary = sentence;
  next.gist = sentence;
  if (typeof next.main_idea_en === "string") {
    var english = toSingleSentence(next.main_idea_en);
    if (english) next.main_idea_en = english;
  }
  console.log("핵심 요약", next.summary || "");
  return next;
}

function renderSummary(data) {
  data = normalizeSummaryPayload(data);
  var points = asArray(data.points);
  var pointsHtml = points.map(function (point, index) {
    return ''
      + '<li class="point">'
      + '<span class="sheet-no serif">' + String(index + 1).padStart(2, "0") + "</span>"
      + "<div><p class=\"passage-face text-[15px] leading-7\">" + textBlock(point.en) + "</p>"
      + '<p class="note">' + textBlock(point.ko) + "</p></div></li>";
  }).join("");
  var core = toSingleSentence(data.summary || data.gist || data.title || "") || "요약";
  return ''
    + '<p class="core-summary-text">' + textBlock(core) + "</p>"
    + (pointsHtml ? '<ol class="mt-6 space-y-4">' + pointsHtml + "</ol>" : "")
    + (data.main_idea_en
      ? '<blockquote class="pull passage-face">' + textBlock(data.main_idea_en) + "</blockquote>"
      : "");
}

function renderAnnotate(data) {
  var structures = asArray(data.structures).map(function (item) {
    return ''
      + '<article class="note-card">'
      + '<p class="q-kicker">' + textBlock(item.label) + "</p>"
      + '<p class="passage-face mt-2 text-[16px] leading-7 break-words">“' + textBlock(item.excerpt) + "”</p>"
      + '<p class="mt-3 text-sm leading-6 break-words">' + textBlock(item.explanation) + "</p>"
      + (item.paraphrase
        ? '<p class="note"><span class="navy font-semibold">쉽게 쓰면 </span>' + textBlock(item.paraphrase) + "</p>"
        : "")
      + "</article>";
  }).join("");
  var vocabulary = asArray(data.vocabulary).map(function (item) {
    return ''
      + '<div class="vocab-row">'
      + "<div><p class=\"serif text-base\">" + textBlock(item.word) + "</p>"
      + '<p class="gold text-xs">' + textBlock(item.pos) + "</p></div>"
      + "<div><p class=\"text-sm font-semibold\">" + textBlock(item.meaning) + "</p>"
      + '<p class="note">' + textBlock(item.context) + "</p></div></div>";
  }).join("");
  return ''
    + '<h3 class="section-title">구문</h3>'
    + '<div class="mt-3 space-y-3">' + (structures || '<p class="empty-note">표시할 구문이 없습니다.</p>') + "</div>"
    + '<h3 class="section-title spaced">어휘</h3>'
    + '<div class="vocab">'
    + (vocabulary || '<p class="empty-note py-3">표시할 어휘가 없습니다.</p>') + "</div>";
}

function normalizeQuestionType(rawType) {
  var key = String(rawType || "").trim().toLowerCase().replace(/[-\s]+/g, "_");
  if (key === "blank" || key === "blanks" || key === "blank_inference" || key === "cloze") return "blank";
  if (key === "ordering" || key === "order" || key === "paragraph_ordering" || key === "sentence_ordering") return "ordering";
  if (key === "topic_sentence" || key === "topic" || key === "main_idea" || key === "topic_identification" || key === "main_sentence") return "topic_sentence";
  return "";
}

function optionWordCount(text) {
  var matches = String(text || "").match(/[A-Za-z0-9가-힣]+(?:['’-][A-Za-z0-9]+)*/g);
  return matches ? matches.length : 0;
}

var FORBIDDEN_EXPLANATION_BOILERPLATE = [
  "앞 문장들이 전개한 논리적 흐름을 종합할 때",
  "나머지 선지들은 논리 방향을 반대로 뒤집거나",
  "나머지 선지들은 모두 오답",
  "필자의 태도를 왜곡하거나 지문 범위를 벗어난 오답입니다",
  "문맥상 가장 자연스럽게 핵심 주장을 완성하며",
  "단순 어휘가 아니라 지문의 핵심 논지를 마무리하는"
];

function normalizeQuoteWords(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .match(/[a-z0-9]+(?:'[a-z0-9]+)?/g) || [];
}

function quoteExistsInPassage(quote, sourcePassage) {
  var passageWords = normalizeQuoteWords(sourcePassage);
  if (passageWords.length < 6) return true;
  var rawQuote = String(quote || "").trim();
  if (!rawQuote) return false;
  var segments = rawQuote.split(/\.{2,}|…|\s*_{3,}\s*/).map(function (s) { return s.trim(); }).filter(Boolean);
  if (!segments.length) return false;
  var passageJoined = " " + passageWords.join(" ") + " ";
  var checkedAny = false;
  for (var i = 0; i < segments.length; i += 1) {
    var segWords = normalizeQuoteWords(segments[i]);
    if (segWords.length < 2) continue;
    checkedAny = true;
    if (passageJoined.indexOf(" " + segWords.join(" ") + " ") < 0) return false;
  }
  if (!checkedAny) {
    var allWords = normalizeQuoteWords(rawQuote);
    if (allWords.length < 2) return false;
    return passageJoined.indexOf(" " + allWords.join(" ") + " ") >= 0;
  }
  return true;
}

function normalizeExplanationObject(exp) {
  if (!exp || typeof exp !== "object" || Array.isArray(exp)) {
    var rawText = String(exp || "").trim();
    return {
      passageClues: [],
      stepByStepReasoning: rawText ? [rawText] : [],
      distractorAnalysis: []
    };
  }
  var clues = asArray(exp.passageClues).map(function (c) {
    if (!c || typeof c !== "object") return null;
    var quote = String(c.quote || "").trim().replace(/^["'“”]+|["'“”]+$/g, "");
    var translation = String(c.translation || "").trim();
    var analysis = String(c.analysis || "").trim();
    if (!quote && !translation && !analysis) return null;
    return { quote: quote, translation: translation, analysis: analysis };
  }).filter(Boolean);
  var steps = asArray(exp.stepByStepReasoning).map(function (s) {
    return String(s || "").trim();
  }).filter(Boolean);
  var seenNums = {};
  var distractors = asArray(exp.distractorAnalysis).map(function (d) {
    if (!d || typeof d !== "object") return null;
    var num = Number(d.choiceNumber);
    if (!num || num < 1 || num > 5 || seenNums[num]) return null;
    seenNums[num] = true;
    var isCorrect = Boolean(d.isCorrect);
    return {
      choiceNumber: num,
      choiceTranslation: String(d.choiceTranslation || "").trim(),
      isCorrect: isCorrect,
      verdictTag: String(d.verdictTag || (isCorrect ? "정답" : "오답")).trim(),
      reason: String(d.reason || "").trim()
    };
  }).filter(Boolean).sort(function (a, b) {
    return a.choiceNumber - b.choiceNumber;
  });
  return {
    passageClues: clues,
    stepByStepReasoning: steps,
    distractorAnalysis: distractors
  };
}

function explanationIsReady(exp, answer, sourcePassage) {
  if (!exp || typeof exp !== "object" || Array.isArray(exp)) return false;
  var clues = asArray(exp.passageClues);
  var steps = asArray(exp.stepByStepReasoning);
  var distractors = asArray(exp.distractorAnalysis);
  if (!clues.length) return false;
  for (var i = 0; i < clues.length; i += 1) {
    var c = clues[i];
    if (normalizeQuoteWords(c.quote).length < 3) return false;
    if (sourcePassage && !quoteExistsInPassage(c.quote, sourcePassage)) return false;
    if (!/[가-힣]/.test(String(c.translation || "")) || String(c.translation || "").length < 6) return false;
    if (!/[가-힣]/.test(String(c.analysis || "")) || String(c.analysis || "").length < 12) return false;
  }
  if (steps.length < 2) return false;
  if (steps.some(function (s) { return !/[가-힣]/.test(s) || s.length < 12; })) return false;
  if (distractors.length !== 5) return false;
  var correctItems = distractors.filter(function (d) { return d.isCorrect; });
  if (correctItems.length !== 1 || correctItems[0].choiceNumber !== answer) return false;
  for (var j = 0; j < distractors.length; j += 1) {
    if (distractors[j].choiceNumber !== j + 1) return false;
    if (!/[가-힣]/.test(distractors[j].choiceTranslation) || distractors[j].choiceTranslation.length < 4) return false;
    if (!/[가-힣]/.test(distractors[j].reason) || distractors[j].reason.length < 15) return false;
  }
  var combined = clues.map(function (c) { return c.analysis; }).concat(steps).concat(distractors.map(function (d) { return d.reason; })).join(" ");
  if (combined.length < 150) return false;
  for (var k = 0; k < FORBIDDEN_EXPLANATION_BOILERPLATE.length; k += 1) {
    if (combined.indexOf(FORBIDDEN_EXPLANATION_BOILERPLATE[k]) >= 0) return false;
  }
  return true;
}

function normalizeTransformPayload(data, rawPassage) {
  var src = data && typeof data === "object" ? data : {};
  var gradeCode = GRADE_LEVELS[src.gradeLevel] ? src.gradeLevel : (selectedGradeLevel || "G3");
  var profile = GRADE_LEVELS[gradeCode] || GRADE_LEVELS.G3;
  var gradeLabel = String(src.gradeLabel || profile.badge).trim();
  var byType = {};

  function register(item, fallbackType) {
    if (!item || typeof item !== "object") return;
    var qType = normalizeQuestionType(item.questionType || item.type || fallbackType);
    if (!qType || byType[qType]) return;
    var copy = {};
    Object.keys(item).forEach(function (k) { copy[k] = item[k]; });
    copy.questionType = qType;
    if (copy.explanation && typeof copy.explanation === "object") {
      copy.explanation = normalizeExplanationObject(copy.explanation);
    }
    if (qType === "topic_sentence" && !String(copy.passage || "").trim() && rawPassage) {
      copy.passage = rawPassage;
    }
    byType[qType] = copy;
  }

  asArray(src.questions).forEach(function (qItem) { register(qItem, ""); });
  if (src.blank && typeof src.blank === "object") register(src.blank, "blank");
  asArray(src.blanks).forEach(function (bItem) { register(bItem, "blank"); });
  if (src.ordering && !Array.isArray(src.ordering) && typeof src.ordering === "object") {
    register(src.ordering, "ordering");
  } else {
    asArray(src.ordering).forEach(function (oItem) { register(oItem, "ordering"); });
  }
  if (src.topic_sentence && typeof src.topic_sentence === "object") register(src.topic_sentence, "topic_sentence");
  if (src.topicSentence && typeof src.topicSentence === "object") register(src.topicSentence, "topic_sentence");
  asArray(src.topic_sentences).forEach(function (tItem) { register(tItem, "topic_sentence"); });

  var questions = TRANSFORM_QUESTION_TYPES.map(function (t) { return byType[t]; }).filter(Boolean);
  return {
    transcript: String(src.transcript || ""),
    demo: Boolean(src.demo),
    sourcePassage: String(rawPassage || src.sourcePassage || (byType.topic_sentence && byType.topic_sentence.passage) || ""),
    gradeLevel: gradeCode,
    gradeLabel: gradeLabel,
    questions: questions,
    blanks: byType.blank ? [byType.blank] : [],
    ordering: byType.ordering ? [byType.ordering] : [],
    topic_sentence: byType.topic_sentence || null
  };
}

function transformIsReady(data, rawPassage) {
  var questions = asArray(data && data.questions);
  if (questions.length !== TRANSFORM_QUESTION_TYPES.length) return false;
  var sourcePassage = String(rawPassage || (data && data.sourcePassage) || "").trim();
  var seen = {};
  return questions.every(function (item) {
    if (!item || typeof item !== "object") return false;
    var qType = normalizeQuestionType(item.questionType || item.type);
    if (!qType || seen[qType]) return false;
    seen[qType] = true;
    var opts = asArray(item.options).map(function (o) { return String(o || "").trim(); }).filter(Boolean);
    if (opts.length !== 5) return false;
    var uniq = {};
    opts.forEach(function (o) { uniq[o.toLowerCase()] = 1; });
    if (Object.keys(uniq).length < 5) return false;
    var ans = answerNumber(item.answer, opts.length);
    if (!ans) return false;
    if (qType === "blank") {
      if (!/_{3,}|\[blank\]/i.test(String(item.passage || ""))) return false;
      var counts = opts.map(optionWordCount);
      var multi = counts.filter(function (c) { return c >= 2; }).length;
      if (counts[ans - 1] < 2 || multi < 4) return false;
    } else if (qType === "ordering") {
      if (!String(item.intro || "").trim()) return false;
      var sents = asArray(item.sentences);
      if (sents.length !== 3) return false;
      if (sents.some(function (s) { return !String(typeof s === "string" ? s : (s && s.text) || "").trim(); })) return false;
    } else if (qType === "topic_sentence") {
      var fullCount = opts.filter(function (o) { return optionWordCount(o) >= 3; }).length;
      if (fullCount < 4) return false;
    }
    return explanationIsReady(item.explanation, ans, sourcePassage);
  }) && TRANSFORM_QUESTION_TYPES.every(function (t) { return Boolean(seen[t]); });
}

function renderTransformQuestion(item, index, badgeText) {
  var qType = normalizeQuestionType(item && (item.questionType || item.type));
  if (qType === "blank") {
    return questionCard({
      index: index,
      questionType: "blank",
      typeLabel: "빈칸 추론",
      badge: badgeText,
      instruction: item.instruction || "다음 빈칸에 들어갈 말로 가장 적절한 것을 고르시오.",
      body: '<p class="passage-face text-[16px] leading-8 break-words">' + renderBlankPassage(item.passage) + "</p>",
      options: item.options,
      answer: item.answer,
      clue: item.clue || "",
      explanation: item.explanation
    });
  }
  if (qType === "ordering") {
    var sentences = asArray(item.sentences).map(function (sentence, sentenceIndex) {
      var label = sentence && sentence.label ? sentence.label : String.fromCharCode(65 + sentenceIndex);
      var text = typeof sentence === "string" ? sentence : (sentence && sentence.text) || "";
      return '<div class="order-block"><p class="passage-face text-[15px] leading-7 break-words"><span class="navy font-sans font-bold">(' + esc(label) + ")</span> " + textBlock(text) + "</p></div>";
    }).join("");
    return questionCard({
      index: index,
      questionType: "ordering",
      typeLabel: "글의 순서 배열",
      badge: badgeText,
      instruction: item.instruction || "주어진 글 다음에 이어질 글의 순서로 가장 적절한 것을 고르시오.",
      body: ''
        + '<div class="intro-block passage-face">' + textBlock(item.intro) + "</div>"
        + '<div class="sentence-list mt-3">' + sentences + "</div>",
      options: item.options,
      answer: item.answer,
      clue: item.clue || "",
      explanation: item.explanation
    });
  }
  if (qType === "topic_sentence") {
    var passageHtml = String(item.passage || "").trim()
      ? '<div class="intro-block passage-face">' + textBlock(item.passage) + "</div>"
      : "";
    return questionCard({
      index: index,
      questionType: "topic_sentence",
      typeLabel: "주제문 찾기",
      badge: badgeText,
      instruction: item.instruction || "다음 글의 핵심 주장을 가장 잘 나타내는 주제문(Topic Sentence)으로 가장 적절한 것을 고르시오.",
      body: passageHtml,
      options: item.options,
      answer: item.answer,
      logicStructure: item.logicStructure || "",
      clue: item.clue || "",
      explanation: item.explanation
    });
  }
  return "";
}

function renderTransform(data) {
  var normalized = normalizeTransformPayload(data, "");
  var badgeText = normalized.gradeLabel;
  var questions = asArray(normalized.questions);
  if (!questions.length) {
    return '<p class="empty-note">문제를 만들지 못했습니다. 제출 버튼으로 한 번 더 실행해 주세요.</p>';
  }
  var sectionTitles = {
    blank: "유형 01 · 고난도 빈칸 추론",
    ordering: "유형 02 · 글의 순서 배열",
    topic_sentence: "유형 03 · 주제문 찾기"
  };
  return questions.map(function (item, idx) {
    var qType = normalizeQuestionType(item.questionType || item.type);
    var headingClass = idx === 0 ? "section-title" : "section-title spaced";
    var title = (sectionTitles[qType] || "변형 문항") + " · " + badgeText;
    return ''
      + '<h3 class="' + headingClass + '">' + esc(title) + "</h3>"
      + '<div class="mt-3 space-y-4">' + renderTransformQuestion(item, idx + 1, badgeText) + "</div>";
  }).join("");
}

var RENDERERS = {
  translate: renderTranslate,
  summary: renderSummary,
  annotate: renderAnnotate,
  transform: renderTransform
};

var DEMO_PASSAGE = "A close reading begins with the words on the page. The opening image often tells the reader how to look. Meaning gathers only after that attention is paid.";

var LEX = {};
var NAMES = {
  smith: "스미스", kim: "김", hart: "하트", lee: "이", park: "박", cho: "조", jones: "존스",
  john: "존", mary: "메리", jane: "제인", brown: "브라운", miller: "밀러", tom: "톰",
  james: "제임스", david: "데이비드", michael: "마이클", elizabeth: "엘리자베스",
  william: "윌리엄", george: "조지", henry: "헨리", emma: "에마", oliver: "올리버",
  alice: "앨리스", peter: "피터", anna: "안나", sarah: "사라", grace: "그레이스"
};
var TITLES = { mr: "씨", mrs: "부인", ms: "양", miss: "양", dr: "박사", prof: "교수", sir: "경" };
var SPEECH = {};
"say says said tell told talk talked speak spoke ask asked reply replied answer answered whisper whispered shout shouted mutter muttered add added explain explained cry cried yell yelled remark remarked note noted wonder wondered exclaim exclaimed continue continued insist insisted admit admitted agree agreed promise promised warn warned announce announced think thought figure figured".split(/\s+/).forEach(function (key) {
  SPEECH[key] = 1;
});

function copyEntry(entry) {
  var out = {};
  var key;
  for (key in entry) if (Object.prototype.hasOwnProperty.call(entry, key)) out[key] = entry[key];
  return out;
}

function addJong(syllable, jongName) {
  var jongId = { "ㄴ": 4, "ㄹ": 8 };
  var source = String(syllable || "");
  var code = source.charCodeAt(source.length - 1);
  if (code < 0xac00 || code > 0xd7a3 || !jongId[jongName]) return source;
  var base = code - 0xac00;
  if (base % 28 !== 0) return source;
  return source.slice(0, -1) + String.fromCharCode(0xac00 + base + jongId[jongName]);
}

function hasBatchim(text) {
  var core = String(text || "").replace(/[^가-힣]/g, "");
  if (!core) return false;
  var last = core.charCodeAt(core.length - 1);
  if (last < 0xac00 || last > 0xd7a3) return false;
  return (last - 0xac00) % 28 !== 0;
}

function attachParticle(body, particle) {
  var noun = body || "그것";
  if (!particle) return noun;
  if (particle === "로") return noun + (hasBatchim(noun) ? "으로" : "로");
  if (particle === "로서") return noun + (hasBatchim(noun) ? "으로서" : "로서");
  if (particle === "위해") return noun + (hasBatchim(noun) ? "을 위해" : "를 위해");
  if (particle === "와 함께") return noun + (hasBatchim(noun) ? "과 함께" : "와 함께");
  if (particle === "와 맞물려") return noun + (hasBatchim(noun) ? "과 맞물려" : "와 맞물려");
  if (particle === "와 결합하여") return noun + (hasBatchim(noun) ? "과 결합하여" : "와 결합하여");
  if (particle === "와 관련된") return noun + (hasBatchim(noun) ? "과 관련된" : "와 관련된");
  if (particle === "를 동반한") return noun + (hasBatchim(noun) ? "을 동반한" : "를 동반한");
  if (particle === "로 이어져") return noun + (hasBatchim(noun) ? "으로 이어져" : "로 이어져");
  if (particle === "로부터") return noun + (hasBatchim(noun) ? "으로부터" : "로부터");
  if (particle === "에 대해" || particle === "에 의해" || particle === "에 따르면" || particle === "에도 불구하고" || particle === "에 힘입어" || particle === "에 뒤이어" || particle === "에 기반하여") return noun + particle;
  if (/^(안으로|위로|통해|사이에|후에|전에|가운데|가로질러|주위에|뒤에|너머|향해|이후로|가까이에|위에|아래에|옆에|따라|앞에|때문에|대신에|밖으로|측면에서|없이|동안|안에|밖에|까지)$/.test(particle)) {
    return noun + " " + particle;
  }
  return noun + particle;
}

function objectParticle(phrase) {
  var core = String(phrase || "").replace(/[.,\s]+$/g, "");
  if (!core) return "";
  return core + (hasBatchim(core) ? "을" : "를");
}

function topicParticle(phrase) {
  if (!phrase) return "";
  return phrase + (hasBatchim(phrase) ? "은" : "는");
}

function subjectParticle(phrase) {
  if (!phrase) return "";
  return phrase + (hasBatchim(phrase) ? "이" : "가");
}

function addPos(pos, map) {
  Object.keys(map).forEach(function (key) {
    LEX[key] = { pos: pos, key: key, ko: map[key] };
  });
}

function addAdj(key, base, attr) {
  LEX[key] = { pos: "adj", key: key, base: base, attr: attr || "", ko: attr || base };
}

function addVerb(key, base, extra) {
  extra = extra || {};
  LEX[key] = {
    pos: "v",
    key: key,
    base: base,
    past: extra.p || "",
    present: extra.n || "",
    mod: extra.m || "",
    imp: extra.i || "",
    quot: extra.q || "",
    form: extra.f || "",
    alt: extra.a || "",
    ko: ""
  };
}

function addPron(key, topic, ga, obj, poss) {
  LEX[key] = { pos: "pron", key: key, topic: topic, ga: ga, obj: obj, poss: poss || "", ko: topic || obj || "" };
}

addPos("det", {
  a: "", an: "", the: "", this: "이", these: "이러한", those: "저러한",
  some: "어떤", any: "어떤", every: "모든", each: "각각의", no: "없는", another: "또 다른"
});
addPos("disc", {
  maybe: "아마도", perhaps: "아마도", please: "제발", then: "그때"
});
addPos("adv", {
  often: "자주", frequently: "자주", usually: "대개", always: "항상", never: "결코",
  slowly: "천천히", quietly: "조용히", early: "일찍", really: "정말", already: "이미",
  only: "오직", also: "또한", just: "바로", even: "심지어", still: "여전히", almost: "거의",
  enough: "충분히", now: "이제", here: "여기", there: "거기에", how: "어떻게", why: "왜",
  well: "잘", too: "너무", very: "매우", so: "아주", quite: "꽤", more: "더", most: "가장",
  soon: "곧", again: "다시", once: "한 번", today: "오늘", tomorrow: "내일", yesterday: "어제",
  sometimes: "때때로", especially: "특히", finally: "마침내", suddenly: "갑자기",
  quickly: "빠르게", easily: "쉽게", together: "함께", away: "떨어져", past: "지나쳐",
  not: "", rather: "오히려", else: "그 밖에", ago: "전에", later: "나중에", hard: "열심히"
});
addPos("sub", {
  when: "때", if: "만약", although: "비록", though: "비록", because: "왜냐하면",
  while: "동안", whereas: "반면에", unless: "아니라면", whether: "인지"
});
addPos("conj", { and: "그리고", or: "또는", but: "그러나", nor: "그리고 않다", yet: "그러나" });
"in on at to into onto with from of as by for about through over under between after before without within during against among across around behind beyond toward towards until till since despite near above below beside along via upon inside outside".split(/\s+/).forEach(function (key) {
  LEX[key] = { pos: "prep", key: key, ko: "" };
});
["can", "could", "will", "would", "may", "might", "must", "should", "shall"].forEach(function (key) {
  LEX[key] = { pos: "modal", key: key, ko: "" };
});
["be", "am", "is", "are"].forEach(function (key) {
  LEX[key] = { pos: "be", key: key, base: "이다", past: "이었다", present: "이다", form: "" };
});
["was", "were", "been"].forEach(function (key) {
  LEX[key] = { pos: "be", key: key, base: "이다", past: "이었다", present: "이다", form: "past" };
});
LEX.being = { pos: "be", key: "being", base: "이다", form: "ing", ko: "" };

addPron("i", "나는", "내가", "나를", "나의");
addPron("you", "당신은", "당신이", "당신을", "당신의");
addPron("he", "그는", "그가", "그를", "그의");
addPron("she", "그녀는", "그녀가", "그녀를", "그녀의");
addPron("we", "우리는", "우리가", "우리를", "우리의");
addPron("they", "그들은", "그들이", "그들을", "그들의");
addPron("it", "그것은", "그것이", "그것을", "그것의");
addPron("me", "나는", "내가", "나를", "나의");
addPron("him", "그는", "그가", "그를", "그의");
addPron("her", "그녀는", "그녀가", "그녀를", "그녀의");
addPron("us", "우리는", "우리가", "우리를", "우리의");
addPron("them", "그들은", "그들이", "그들을", "그들의");
addPron("my", "나는", "내가", "나를", "나의");
addPron("your", "당신은", "당신이", "당신을", "당신의");
addPron("his", "그는", "그가", "그를", "그의");
addPron("our", "우리는", "우리가", "우리를", "우리의");
addPron("their", "그들은", "그들이", "그들을", "그들의");
addPron("its", "그것은", "그것이", "그것을", "그것의");
addPron("who", "누구는", "누가", "누구를", "누구의");
addPron("what", "무엇은", "무엇이", "무엇을", "무엇의");
addPron("which", "어느 것은", "어느 것이", "어느 것을", "");

addAdj("good", "좋다", "좋은");
addAdj("smart", "똑똑하다", "똑똑한");
addAdj("new", "새롭다", "새로운");
addAdj("old", "오래되다", "오래된");
addAdj("mere", "단순하다", "단순한");
addAdj("demanding", "힘들다", "힘든");
addAdj("quiet", "조용하다", "조용한");
addAdj("single", "하나이다", "하나의");
addAdj("concrete", "구체적이다", "구체적인");
addAdj("literary", "문학이다", "문학");
addAdj("moral", "도덕적이다", "도덕적인");
addAdj("unexpected", "뜻밖이다", "뜻밖의");
addAdj("repeated", "반복되다", "반복된");
addAdj("cracked", "금이 가다", "금이 간");
addAdj("unopened", "열리지 않다", "열리지 않은");
addAdj("close", "정밀하다", "정밀한");
addAdj("important", "중요하다", "중요한");
addAdj("small", "작다", "작은");
addAdj("big", "크다", "큰");
addAdj("large", "크다", "큰");
addAdj("great", "훌륭하다", "훌륭한");
addAdj("young", "젊다", "젊은");
addAdj("long", "길다", "긴");
addAdj("high", "높다", "높은");
addAdj("different", "다르다", "다른");
addAdj("same", "동일하다", "동일한");
addAdj("few", "적다", "적은");
addAdj("much", "많다", "많은");
addAdj("many", "많다", "많은");
addAdj("such", "그러하다", "그러한");
addAdj("real", "실제이다", "실제의");
addAdj("true", "참이다", "참된");
addAdj("possible", "가능하다", "가능한");
addAdj("simple", "단순하다", "단순한");
addAdj("difficult", "어렵다", "어려운");
addAdj("easy", "쉽다", "쉬운");
addAdj("strong", "강하다", "강한");
addAdj("clear", "분명하다", "분명한");
addAdj("happy", "행복하다", "행복한");
addAdj("sure", "확실하다", "확실한");
addAdj("whole", "전체이다", "전체의");
addAdj("common", "흔하다", "흔한");
addAdj("main", "주되다", "주된");
addAdj("special", "특별하다", "특별한");
addAdj("final", "마지막이다", "마지막");
addAdj("following", "뒤따르다", "다음의");
addAdj("human", "인간이다", "인간의");
addAdj("social", "사회적이다", "사회적인");
addAdj("original", "원래이다", "원래의");
addAdj("modern", "현대적이다", "현대의");
addAdj("certain", "특정하다", "특정한");
addAdj("own", "자신이다", "자신의");
addAdj("next", "다음이다", "다음");
addAdj("first", "첫이다", "첫");
addAdj("last", "마지막이다", "마지막");
addAdj("little", "작다", "작은");
addAdj("bad", "나쁘다", "나쁜");
addAdj("best", "가장 좋다", "가장 좋은");
addAdj("better", "더 좋다", "더 좋은");
addAdj("able", "할 수 있다", "할 수 있는");
addAdj("full", "가득하다", "가득한");
addAdj("empty", "비다", "빈");
addAdj("dark", "어둡다", "어두운");
addAdj("ready", "준비되다", "준비된");
addAdj("short", "짧다", "짧은");
addAdj("beautiful", "아름답다", "아름다운");
addAdj("careful", "신중하다", "신중한");
addAdj("useful", "유용하다", "유용한");
addAdj("serious", "심각하다", "심각한");
addAdj("various", "다양하다", "다양한");
addAdj("recent", "최근이다", "최근의");
addAdj("public", "공공이다", "공공의");
addAdj("private", "사적이다", "사적인");
addAdj("local", "지역적이다", "지역의");
addAdj("available", "이용 가능하다", "이용 가능한");
addAdj("likely", "가능성이 있다", "~할 것 같은");
addAdj("opening", "도입이다", "도입");
addAdj("economic", "경제적이다", "경제적");
addAdj("political", "정치적이다", "정치적");
addAdj("cultural", "문화적이다", "문화적");
addAdj("attractive", "매력적이다", "매력적인");
addAdj("natural", "자연스럽다", "자연스러운");
addAdj("national", "국가적이다", "국가적");
addAdj("international", "국제적이다", "국제적");
addAdj("global", "세계적이다", "세계적");
addAdj("personal", "개인적이다", "개인적");
addAdj("official", "공식적이다", "공식적");
addAdj("general", "일반적이다", "일반적인");
addAdj("major", "주요하다", "주요한");
addAdj("current", "현재이다", "현재의");
addAdj("similar", "유사하다", "유사한");
addAdj("potential", "잠재적이다", "잠재적인");
addAdj("inbound", "해외 유입이다", "해외 유입");
addAdj("outbound", "해외 진출이다", "해외 송출");
addAdj("domestic", "국내이다", "국내");
addAdj("foreign", "외국이다", "해외");
addAdj("significant", "상당하다", "상당한");
addAdj("substantial", "실질적이다", "실질적인");
addAdj("rapid", "급격하다", "급격한");
addAdj("steady", "꾸준하다", "꾸준한");
addAdj("sustainable", "지속 가능하다", "지속 가능한");
addAdj("prominent", "두드러지다", "저명한");
addAdj("notable", "주목할 만하다", "주목할 만한");
addPos("adv", { alike: "마찬가지로", equally: "동등하게", however: "그러나", therefore: "따라서", thus: "그리하여", instead: "대신에" });

addPos("n", {
  garden: "정원", kitchen: "부엌", dog: "개", food: "음식", junk: "잡동사니",
  library: "도서관", train: "기차", noon: "정오", rain: "비", book: "책", books: "책",
  word: "단어", words: "단어들", skill: "능력", skills: "능력", reader: "독자", readers: "독자들",
  critic: "비평가", critics: "비평가들", novel: "소설", paragraph: "문단", threshold: "문턱",
  window: "창문", clock: "시계", letter: "편지", scene: "장면", weather: "날씨", plot: "플롯",
  writer: "작가", instruction: "지시", instructions: "지시", detail: "세부 사항", details: "세부 사항",
  interpretation: "해석", verb: "동사", shift: "변화", tense: "시제", pronoun: "대명사",
  design: "설계", description: "묘사", argument: "주장", attention: "주의", claim: "주장",
  meaning: "의미", patience: "인내", form: "형태", understanding: "이해", image: "이미지",
  page: "지면", pages: "지면", passage: "지문", work: "일", reading: "읽기", case: "경우", cases: "경우",
  student: "학생", students: "학생", class: "수업", key: "열쇠", people: "사람들", person: "사람",
  time: "시간", way: "방식", day: "날", year: "해", world: "세계", life: "삶", hand: "손",
  part: "부분", place: "장소", week: "주", home: "집", water: "물", room: "방", story: "이야기",
  fact: "사실", house: "집", friend: "친구", idea: "생각", city: "도시", name: "이름",
  door: "문", art: "예술", history: "역사", result: "결과", reason: "이유", moment: "순간",
  teacher: "교사", education: "교육", morning: "아침", night: "밤", question: "질문",
  answer: "답", problem: "문제", example: "예", sentence: "문장", language: "언어",
  english: "영어", school: "학교", child: "아이", children: "아이들", man: "남자", woman: "여자",
  family: "가족", country: "나라", money: "돈", job: "일자리", group: "집단", number: "수",
  system: "체계", program: "과정", information: "정보", research: "연구", change: "변화",
  end: "끝", side: "쪽", kind: "종류", head: "머리", line: "줄", point: "요점", area: "영역",
  level: "수준", body: "몸", face: "얼굴", eye: "눈", hand: "손", voice: "목소리",
  paper: "종이", table: "탁자", street: "거리", road: "길", car: "자동차", hour: "시간",
  thing: "것", things: "것들", something: "무언가", anything: "무엇이든", nothing: "아무것도",
  everything: "모든 것", someone: "누군가", anyone: "누구든", everyone: "모두",
  lot: "많음", lots: "많음", sort: "종류", type: "유형", sense: "의미", order: "순서",
  power: "힘", law: "법", war: "전쟁", peace: "평화", love: "사랑", death: "죽음",
  mind: "마음", heart: "마음", soul: "영혼", god: "신", nature: "자연", society: "사회",
  culture: "문화", experience: "경험", knowledge: "지식", truth: "진실", value: "가치",
  choice: "선택", decision: "결정", effort: "노력", success: "성공", failure: "실패",
  goal: "목표", plan: "계획", future: "미래", past: "과거", present: "현재",
  beginning: "시작", process: "과정", effect: "효과", cause: "원인", evidence: "증거",
  opinion: "의견", view: "견해", role: "역할", relationship: "관계", difference: "차이",
  community: "공동체", company: "회사", government: "정부", president: "대통령",
  parent: "부모", mother: "어머니", father: "아버지", brother: "형제", sister: "자매",
  boy: "소년", girl: "소녀", doctor: "의사", patient: "환자", hospital: "병원",
  movie: "영화", music: "음악", song: "노래", game: "경기", team: "팀", player: "선수",
  food: "음식", water: "물", coffee: "커피", bread: "빵", house: "집", room: "방",
  window: "창문", door: "문", light: "빛", sound: "소리", color: "색", picture: "그림",
  letter: "편지", message: "메시지", phone: "전화", computer: "컴퓨터", data: "자료",
  text: "글", author: "저자", character: "인물", chapter: "장", theme: "주제",
  symbol: "상징", pattern: "패턴", context: "맥락", structure: "구조", style: "문체",
  tone: "어조", mood: "분위기", narrator: "화자", audience: "독자층", purpose: "목적",
  introduction: "도입", conclusion: "결론", summary: "요약", example: "예시",
  paragraph: "문단", sentence: "문장", phrase: "구", clause: "절", subject: "주어",
  object: "목적어", adjective: "형용사", adverb: "부사", noun: "명사",
  opening: "도입", threshold: "문턱", scene: "장면", weather: "날씨",
  benefit: "이득", benefits: "이득", culturtainment: "컬처테인먼트",
  politician: "정치인", politicians: "정치인들", policy: "정책", policies: "정책",
  maker: "입안자", makers: "입안자들", economy: "경제", entertainment: "엔터테인먼트",
  industry: "산업", market: "시장", resource: "자원", resources: "자원",
  strategy: "전략", development: "발전", growth: "성장", interest: "관심",
  support: "지지", public: "대중",
  increase: "증가", decreases: "감소", decrease: "감소",
  visitor: "방문객", visitors: "방문객", tourist: "관광객", tourists: "관광객",
  tourism: "관광 산업", event: "행사", events: "행사들",
  profile: "위상", impact: "영향", factor: "요인", factors: "요인들",
  sector: "부문", sectors: "부문들", revenue: "수익", investment: "투자",
  destination: "방문지", destinations: "방문지", region: "지역", regions: "지역",
  infrastructure: "기반 시설", reputation: "평판",
  initiative: "구상", initiatives: "추진 과제", authority: "당국", authorities: "당국",
  travel: "여행", accommodation: "숙박", accommodations: "숙박 시설",
  retail: "소매업", hospitality: "환대 산업", transportation: "교통",
  spending: "지출", expenditure: "지출", consumption: "소비",
  opportunity: "기회", opportunities: "기회들", advantage: "이점", advantages: "이점들"
});

addVerb("go", "가다", { p: "갔다", n: "간다", m: "갈", i: "가" });
addVerb("went", "가다", { p: "갔다", n: "간다", m: "갈", f: "past" });
addVerb("goes", "가다", { p: "갔다", n: "간다", m: "갈", f: "present" });
addVerb("come", "오다", { p: "왔다", n: "온다", m: "올", i: "와" });
addVerb("came", "오다", { p: "왔다", f: "past" });
addVerb("eat", "먹다", { p: "먹었다", n: "먹는다", m: "먹을", i: "먹어", q: "먹으라고" });
addVerb("have", "가지다", { p: "가졌다", n: "가진다", m: "가질" });
addVerb("has", "가지다", { p: "가졌다", n: "가진다", m: "가질", f: "present" });
addVerb("had", "가지다", { p: "가졌다", n: "가진다", m: "가질", f: "past" });
addVerb("do", "하다", { p: "했다", n: "한다", m: "할" });
addVerb("does", "하다", { p: "했다", n: "한다", m: "할", f: "present" });
addVerb("did", "하다", { p: "했다", n: "한다", m: "할", f: "past" });
addVerb("walk", "걷다", { p: "걸었다", n: "걷는다", m: "걸을", i: "걸어" });
addVerb("walked", "걷다", { p: "걸었다", f: "past" });
addVerb("read", "읽다", { p: "읽었다", n: "읽는다", m: "읽을", i: "읽어" });
addVerb("learn", "배우다", { p: "배웠다", n: "배운다", m: "배울" });
addVerb("learned", "배우다", { p: "배웠다", f: "past" });
addVerb("improve", "향상시키다", { p: "향상시켰다", n: "향상시킨다", m: "향상시킬" });
addVerb("treat", "다루다", { p: "다뤘다", n: "다룬다", m: "다룰" });
addVerb("perform", "수행하다", { p: "수행했다", n: "수행한다", m: "수행할" });
addVerb("performs", "수행하다", { p: "수행했다", n: "수행한다", m: "수행할", f: "present" });
addVerb("train", "훈련시키다", { p: "훈련시켰다", n: "훈련시킨다", m: "훈련시킬" });
addVerb("training", "훈련시키다", { p: "훈련시켰다", n: "훈련시킨다", m: "훈련시킬", f: "ing" });
addVerb("look", "보다", { p: "보았다", n: "본다", m: "볼", i: "봐" });
addVerb("see", "보다", { p: "보았다", n: "본다", m: "볼", i: "봐" });
addVerb("saw", "보다", { p: "보았다", f: "past" });
addVerb("say", "말하다", { p: "말했다", n: "말한다", m: "말할" });
addVerb("says", "말하다", { p: "말했다", n: "말한다", m: "말할", f: "present" });
addVerb("said", "말하다", { p: "말했다", f: "past" });
addVerb("tell", "말하다", { p: "말했다", n: "말한다", m: "말할" });
addVerb("tells", "말하다", { p: "말했다", n: "말한다", f: "present" });
addVerb("told", "말하다", { p: "말했다", f: "past" });
addVerb("figure", "생각하다", { p: "생각했다", n: "생각한다", m: "생각할" });
addVerb("figured", "생각하다", { p: "생각했다", f: "past" });
addVerb("think", "생각하다", { p: "생각했다", n: "생각한다", m: "생각할" });
addVerb("thought", "생각하다", { p: "생각했다", f: "past" });
addVerb("ask", "묻다", { p: "물었다", n: "묻는다", m: "물을", i: "물어" });
addVerb("asked", "묻다", { p: "물었다", f: "past" });
addVerb("wait", "기다리다", { p: "기다렸다", n: "기다린다", m: "기다릴", i: "기다려", q: "기다리라고" });
addVerb("waited", "기다리다", { p: "기다렸다", f: "past" });
addVerb("nod", "끄덕이다", { p: "끄덕였다", n: "끄덕인다", m: "끄덕일" });
addVerb("nodded", "끄덕이다", { p: "끄덕였다", f: "past" });
addVerb("smile", "미소 짓다", { p: "미소 지었다", n: "미소 짓는다", m: "미소 지을" });
addVerb("arrive", "도착하다", { p: "도착했다", n: "도착한다", m: "도착할" });
addVerb("arrived", "도착하다", { p: "도착했다", f: "past" });
addVerb("stay", "머물다", { p: "머물렀다", n: "머문다", m: "머물" });
addVerb("stayed", "머물다", { p: "머물렀다", f: "past" });
addVerb("leave", "떠나다", { p: "떠났다", n: "떠난다", m: "떠날", i: "떠나" });
addVerb("left", "떠나다", { p: "떠났다", n: "떠난다", m: "떠날", f: "past", a: "남겨진" });
addVerb("stop", "멈추다", { p: "멈췄다", n: "멈춘다", m: "멈출", i: "멈춰" });
addVerb("stopped", "멈추다", { p: "멈췄다", f: "past" });
addVerb("establish", "확립하다", { p: "확립했다", n: "확립한다", m: "확립할" });
addVerb("notice", "알아차리다", { p: "알아차렸다", n: "알아차린다", m: "알아차릴" });
addVerb("enter", "들어가다", { p: "들어갔다", n: "들어간다", m: "들어갈" });
addVerb("appear", "보이다", { p: "보였다", n: "보인다", m: "보일" });
addVerb("appears", "보이다", { p: "보였다", n: "보인다", f: "present" });
addVerb("gather", "모이다", { p: "모였다", n: "모인다", m: "모일" });
addVerb("gathers", "모이다", { p: "모였다", n: "모인다", f: "present" });
addVerb("begin", "시작하다", { p: "시작했다", n: "시작한다", m: "시작할" });
addVerb("begins", "시작하다", { p: "시작했다", n: "시작한다", f: "present" });
addVerb("rush", "서두르다", { p: "서둘렀다", n: "서두른다", m: "서두를" });
addVerb("miss", "놓치다", { p: "놓쳤다", n: "놓친다", m: "놓칠" });
addVerb("open", "열다", { p: "열었다", n: "연다", m: "열", i: "열어" });
addVerb("want", "원하다", { p: "원했다", n: "원한다", m: "원할" });
addVerb("need", "필요하다", { p: "필요했다", n: "필요하다", m: "필요할" });
addVerb("use", "사용하다", { p: "사용했다", n: "사용한다", m: "사용할" });
addVerb("find", "찾다", { p: "찾았다", n: "찾는다", m: "찾을" });
addVerb("found", "찾다", { p: "찾았다", f: "past" });
addVerb("give", "주다", { p: "주었다", n: "준다", m: "줄", i: "줘" });
addVerb("gave", "주다", { p: "주었다", f: "past" });
addVerb("take", "가져가다", { p: "가져갔다", n: "가져간다", m: "가져갈" });
addVerb("took", "가져가다", { p: "가져갔다", f: "past" });
addVerb("get", "얻다", { p: "얻었다", n: "얻는다", m: "얻을" });
addVerb("got", "얻다", { p: "얻었다", f: "past" });
addVerb("make", "만들다", { p: "만들었다", n: "만든다", m: "만들" });
addVerb("made", "만들다", { p: "만들었다", f: "past" });
addVerb("know", "알다", { p: "알았다", n: "안다", m: "알" });
addVerb("knew", "알다", { p: "알았다", f: "past" });
addVerb("feel", "느끼다", { p: "느꼈다", n: "느낀다", m: "느낄" });
addVerb("felt", "느끼다", { p: "느꼈다", f: "past" });
addVerb("seem", "보이다", { p: "보였다", n: "보인다", m: "보일" });
addVerb("seems", "보이다", { p: "보였다", n: "보인다", f: "present" });
addVerb("become", "되다", { p: "되었다", n: "된다", m: "될" });
addVerb("keep", "유지하다", { p: "유지했다", n: "유지한다", m: "유지할" });
addVerb("let", "허락하다", { p: "허락했다", n: "허락한다", m: "허락할" });
addVerb("help", "돕다", { p: "도왔다", n: "돕는다", m: "도울" });
addVerb("try", "시도하다", { p: "시도했다", n: "시도한다", m: "시도할" });
addVerb("call", "부르다", { p: "불렀다", n: "부른다", m: "부를" });
addVerb("live", "살다", { p: "살았다", n: "산다", m: "살" });
addVerb("write", "쓰다", { p: "썼다", n: "쓴다", m: "쓸" });
addVerb("speak", "말하다", { p: "말했다", n: "말한다", m: "말할" });
addVerb("hear", "듣다", { p: "들었다", n: "듣는다", m: "들을" });
addVerb("pay", "지불하다", { p: "지불했다", n: "지불한다", m: "지불할" });
addVerb("meet", "만나다", { p: "만났다", n: "만난다", m: "만날" });
addVerb("sit", "앉다", { p: "앉았다", n: "앉는다", m: "앉을" });
addVerb("stand", "서다", { p: "섰다", n: "선다", m: "설" });
addVerb("play", "놀다", { p: "놀았다", n: "논다", m: "놀" });
addVerb("run", "달리다", { p: "달렸다", n: "달린다", m: "달릴" });
addVerb("move", "움직이다", { p: "움직였다", n: "움직인다", m: "움직일" });
addVerb("turn", "돌다", { p: "돌았다", n: "돈다", m: "돌" });
addVerb("turned", "돌다", { p: "돌아섰다", f: "past" });
addVerb("follow", "따르다", { p: "따랐다", n: "따른다", m: "따를" });
addVerb("remember", "기억하다", { p: "기억했다", n: "기억한다", m: "기억할" });
addVerb("forget", "잊다", { p: "잊었다", n: "잊는다", m: "잊을" });
addVerb("decide", "결정하다", { p: "결정했다", n: "결정한다", m: "결정할" });
addVerb("choose", "고르다", { p: "골랐다", n: "고른다", m: "고를" });
addVerb("watch", "지켜보다", { p: "지켜보았다", n: "지켜본다", m: "지켜볼" });
addVerb("study", "공부하다", { p: "공부했다", n: "공부한다", m: "공부할" });
addVerb("understand", "이해하다", { p: "이해했다", n: "이해한다", m: "이해할" });
addVerb("love", "사랑하다", { p: "사랑했다", n: "사랑한다", m: "사랑할" });
addVerb("like", "좋아하다", { p: "좋아했다", n: "좋아한다", m: "좋아할" });
addVerb("start", "시작하다", { p: "시작했다", n: "시작한다", m: "시작할" });
addVerb("bring", "가져오다", { p: "가져왔다", n: "가져온다", m: "가져올" });
addVerb("buy", "사다", { p: "샀다", n: "산다", m: "살" });
addVerb("hold", "잡다", { p: "잡았다", n: "잡는다", m: "잡을" });
addVerb("mean", "의미하다", { p: "의미했다", n: "의미한다", m: "의미할" });
addVerb("include", "포함하다", { p: "포함했다", n: "포함한다", m: "포함할" });
addVerb("provide", "제공하다", { p: "제공했다", n: "제공한다", m: "제공할" });
addVerb("consider", "고려하다", { p: "고려했다", n: "고려한다", m: "고려할" });
addVerb("suggest", "제안하다", { p: "제안했다", n: "제안한다", m: "제안할" });
addVerb("believe", "믿다", { p: "믿었다", n: "믿는다", m: "믿을" });
addVerb("happen", "일어나다", { p: "일어났다", n: "일어난다", m: "일어날" });
addVerb("show", "보여 주다", { p: "보여 주었다", n: "보여 준다", m: "보여 줄" });
addVerb("search", "찾다", { p: "찾았다", n: "찾는다", m: "찾을" });
addVerb("reply", "대답하다", { p: "대답했다", n: "대답한다", m: "대답할" });
addVerb("answer", "대답하다", { p: "대답했다", n: "대답한다", m: "대답할" });
addVerb("explain", "설명하다", { p: "설명했다", n: "설명한다", m: "설명할" });
addVerb("whisper", "속삭이다", { p: "속삭였다", n: "속삭인다", m: "속삭일" });
addVerb("hope", "바라다", { p: "바랐다", n: "바란다", m: "바랄" });
addVerb("wish", "바라다", { p: "바랐다", n: "바란다", m: "바랄" });
addVerb("put", "놓다", { p: "놓았다", n: "놓는다", m: "놓을" });
addVerb("pay", "내다", { p: "냈다", n: "낸다", m: "낼" });
addVerb("boost", "활성화하다", { p: "활성화했다", n: "활성화한다", m: "활성화할" });
addVerb("boosts", "활성화하다", { p: "활성화했다", n: "활성화한다", m: "활성화할", f: "present" });
addVerb("boosted", "활성화하다", { p: "활성화했다", n: "활성화한다", m: "활성화할", f: "past" });
addVerb("attract", "이끌다", { p: "이끌었다", n: "이끈다", m: "이끌" });
addVerb("attracts", "이끌다", { p: "이끌었다", n: "이끈다", m: "이끌", f: "present" });
addVerb("generate", "창출하다", { p: "창출했다", n: "창출한다", m: "창출할" });
addVerb("generates", "창출하다", { p: "창출했다", n: "창출한다", m: "창출할", f: "present" });
addVerb("promote", "촉진하다", { p: "촉진했다", n: "촉진한다", m: "촉진할" });
addVerb("promotes", "촉진하다", { p: "촉진했다", n: "촉진한다", m: "촉진할", f: "present" });
addVerb("enhance", "제고하다", { p: "제고했다", n: "제고한다", m: "제고할" });
addVerb("enhances", "제고하다", { p: "제고했다", n: "제고한다", m: "제고할", f: "present" });
addVerb("develop", "발전시키다", { p: "발전시켰다", n: "발전시킨다", m: "발전시킬" });
addVerb("develops", "발전시키다", { p: "발전시켰다", n: "발전시킨다", m: "발전시킬", f: "present" });
addVerb("developed", "발전시키다", { p: "발전시켰다", n: "발전시킨다", m: "발전시킬", f: "past", a: "발전된" });
addVerb("expand", "확대하다", { p: "확대했다", n: "확대한다", m: "확대할" });
addVerb("stimulate", "촉진하다", { p: "촉진했다", n: "촉진한다", m: "촉진할" });
addVerb("encourage", "장려하다", { p: "장려했다", n: "장려한다", m: "장려할" });
addVerb("drive", "견인하다", { p: "견인했다", n: "견인한다", m: "견인할" });
addAdj("related", "관련되다", "관련");

LEX.train = { pos: "n", key: "train", ko: "기차" };
LEX.training = { pos: "v", key: "training", base: "훈련시키다", past: "훈련시켰다", present: "훈련시킨다", mod: "훈련시킬", form: "ing", ko: "" };
LEX.work = { pos: "n", key: "work", ko: "일" };
LEX.reading = { pos: "n", key: "reading", ko: "읽기" };
LEX.opening = { pos: "adj", key: "opening", base: "도입이다", attr: "도입", ko: "도입" };
LEX.change = { pos: "n", key: "change", ko: "변화" };
LEX.answer = { pos: "n", key: "answer", ko: "답" };
LEX.left = { pos: "v", key: "left", base: "떠나다", past: "떠났다", present: "떠난다", mod: "떠날", form: "past", alt: "남겨진", ko: "" };
LEX.past = { pos: "adv", key: "past", ko: "지나쳐" };
LEX.itself = { pos: "n", key: "itself", ko: "그 자체" };
LEX.that = { pos: "det", key: "that", ko: "그" };
if (LEX.stopped) LEX.stopped.pp = "멈춘";

var PHRASES = [
  { w: ["in", "order", "to"], pos: "prep", key: "in order to", particle: "기 위해" },
  { w: ["so", "as", "to"], pos: "prep", key: "so as to", particle: "기 위해" },
  { w: ["in", "spite", "of"], pos: "prep", particle: "에도 불구하고" },
  { w: ["in", "front", "of"], pos: "prep", particle: "앞에" },
  { w: ["in", "search", "of"], pos: "prep", particle: "찾아" },
  { w: ["on", "top", "of"], pos: "prep", particle: "위에" },
  { w: ["a", "lot", "of"], pos: "adj", attr: "많은", base: "많다", ko: "많은" },
  { w: ["lots", "of"], pos: "adj", attr: "많은", base: "많다", ko: "많은" },
  { w: ["because", "of"], pos: "prep", particle: "때문에" },
  { w: ["instead", "of"], pos: "prep", particle: "대신에" },
  { w: ["out", "of"], pos: "prep", particle: "밖으로" },
  { w: ["according", "to"], pos: "prep", particle: "에 따르면" },
  { w: ["due", "to"], pos: "prep", particle: "때문에" },
  { w: ["next", "to"], pos: "prep", particle: "옆에" },
  { w: ["coupled", "with"], pos: "prep", particle: "와 맞물려" },
  { w: ["combined", "with"], pos: "prep", particle: "와 결합하여" },
  { w: ["associated", "with"], pos: "prep", particle: "와 관련된" },
  { w: ["accompanied", "by"], pos: "prep", particle: "를 동반한" },
  { w: ["driven", "by"], pos: "prep", particle: "에 힘입어" },
  { w: ["followed", "by"], pos: "prep", particle: "에 뒤이어" },
  { w: ["based", "on"], pos: "prep", particle: "에 기반하여" },
  { w: ["resulting", "in"], pos: "prep", particle: "로 이어져" },
  { w: ["high", "profile"], pos: "adj", attr: "주목도 높은", base: "주목도가 높다", ko: "주목도 높은" },
  { w: ["low", "profile"], pos: "adj", attr: "눈에 띄지 않는", base: "눈에 띄지 않는다", ko: "눈에 띄지 않는" },
  { w: ["policy", "maker"], pos: "n", ko: "정책 입안자" },
  { w: ["policy", "makers"], pos: "n", ko: "정책 입안자들" },
  { w: ["visitor", "numbers"], pos: "n", ko: "방문객 수" },
  { w: ["visitor", "number"], pos: "n", ko: "방문객 수" },
  { w: ["not", "only"], pos: "adv", ko: "뿐만 아니라" },
  { w: ["at", "least"], pos: "disc", ko: "적어도" },
  { w: ["of", "course"], pos: "disc", ko: "물론" },
  { w: ["junk", "food"], pos: "n", ko: "정크푸드" }
];

var CONTRACTIONS = {
  "i'm": ["i", "am"], "i'd": ["i", "would"], "i'll": ["i", "will"], "i've": ["i", "have"],
  "you'd": ["you", "would"], "you'll": ["you", "will"], "you've": ["you", "have"], "you're": ["you", "are"],
  "he'd": ["he", "would"], "he'll": ["he", "will"], "he's": ["he", "is"],
  "she'd": ["she", "would"], "she'll": ["she", "will"], "she's": ["she", "is"],
  "we'd": ["we", "would"], "we'll": ["we", "will"], "we've": ["we", "have"], "we're": ["we", "are"],
  "they'd": ["they", "would"], "they'll": ["they", "will"], "they've": ["they", "have"], "they're": ["they", "are"],
  "that's": ["that", "is"], "there's": ["there", "is"], "what's": ["what", "is"], "who's": ["who", "is"],
  "let's": ["let", "us"], "don't": ["do", "not"], "doesn't": ["does", "not"], "didn't": ["did", "not"],
  "can't": ["cannot"], "cannot": ["can", "not"], "won't": ["will", "not"], "wouldn't": ["would", "not"],
  "couldn't": ["could", "not"], "shouldn't": ["should", "not"], "isn't": ["is", "not"], "aren't": ["are", "not"],
  "wasn't": ["was", "not"], "weren't": ["were", "not"], "haven't": ["have", "not"], "hasn't": ["has", "not"],
  "hadn't": ["had", "not"], "it's": ["it", "is"]
};
LEX.cannot = { pos: "modal", key: "cannot", ko: "" };
LEX.not = { pos: "adv", key: "not", ko: "" };

function morphology(key) {
  var rules = [];
  if (key.length > 4 && /ies$/.test(key)) rules.push([key.slice(0, -3) + "y", ""]);
  if (key.length > 5 && /ing$/.test(key)) {
    rules.push([key.slice(0, -3), "ing"]);
    rules.push([key.slice(0, -3) + "e", "ing"]);
  }
  if (key.length > 4 && /ied$/.test(key)) rules.push([key.slice(0, -3) + "y", "past"]);
  if (key.length > 4 && /ed$/.test(key)) {
    rules.push([key.slice(0, -2), "past"]);
    rules.push([key.slice(0, -1), "past"]);
    if (/([bcdfghjklmnpqrstvwxyz])\1ed$/.test(key)) rules.push([key.slice(0, -3), "past"]);
  }
  if (key.length > 3 && /es$/.test(key)) rules.push([key.slice(0, -2), "present"]);
  if (key.length > 3 && /s$/.test(key) && !/ss$/.test(key)) rules.push([key.slice(0, -1), "present"]);
  if (key.length > 4 && /ly$/.test(key)) rules.push([key.slice(0, -2), "ly"]);
  var index;
  for (index = 0; index < rules.length; index += 1) {
    var stem = rules[index][0];
    var form = rules[index][1];
    if (!LEX[stem] || LEX[stem].pos === "x") continue;
    var base = copyEntry(LEX[stem]);
    if (form === "ly") {
      var pred = base.base || base.ko || "";
      var adv = /하다$/.test(pred) ? pred.slice(0, -2) + "하게" : (base.attr || pred);
      if (!adv) continue;
      return { pos: "adv", key: key, ko: adv };
    }
    if (base.pos === "v" && form) base.form = form === "present" ? "present" : form;
    return base;
  }
  return null;
}

function resolveRaw(tok) {
  if (!tok || tok.punct) return tok;
  var key = String(tok.key || "").replace(/[’‘]/g, "'");
  var possessive = /'s$/.test(key);
  if (possessive) key = key.replace(/'s$/, "");
  if (/^\d+$/.test(key)) return { key: key, raw: tok.raw, pos: "n", ko: key, punct: false, possessive: false };
  var found = LEX[key] ? copyEntry(LEX[key]) : (NAMES[key] ? { pos: "name", ko: NAMES[key] } : morphology(key));
  if (!found) found = { pos: "x", ko: "" };
  found.key = key;
  found.raw = tok.raw;
  found.punct = false;
  found.possessive = possessive;
  return found;
}

function glossWord(word) {
  var key = String(word || "").toLowerCase().replace(/[’‘]/g, "'").replace(/'s$/, "");
  var hit = LEX[key] || (NAMES[key] ? { ko: NAMES[key] } : morphology(key));
  if (!hit) return word;
  if (hit.pos === "v") return hit.form === "past" ? (hit.past || hit.base || word) : (hit.base || hit.ko || word);
  return hit.ko || hit.attr || hit.base || hit.topic || word;
}

function stemBase(entry) {
  return (entry && (entry.base || entry.ko)) || "";
}

function modifierOf(entry) {
  if (!entry) return "";
  if (entry.mod) return entry.mod;
  var base = stemBase(entry);
  if (!/다$/.test(base)) return "";
  if (/하다$/.test(base)) return base.slice(0, -2) + "할";
  var stem = base.slice(0, -1);
  if (hasBatchim(stem)) return stem + "을";
  return addJong(stem, "ㄹ");
}

function presentOf(entry) {
  if (!entry) return "";
  if (entry.present) return entry.present;
  var base = stemBase(entry);
  if (!/다$/.test(base)) return entry.ko || "";
  if (/하다$/.test(base)) return base.slice(0, -2) + "한다";
  var stem = base.slice(0, -1);
  if (hasBatchim(stem)) return stem + "는다";
  return addJong(stem, "ㄴ") + "다";
}

function pastOf(entry) {
  if (!entry) return "";
  if (entry.past) return entry.past;
  var base = stemBase(entry);
  if (/하다$/.test(base)) return base.slice(0, -2) + "했다";
  return presentOf(entry);
}

function ingOf(entry) {
  if (!entry) return "";
  var base = stemBase(entry);
  if (!/다$/.test(base)) return entry.ko || "";
  return base.slice(0, -1) + "는";
}

function quotative(entry) {
  if (!entry) return "";
  if (entry.quot) return entry.quot;
  var base = stemBase(entry);
  if (/하다$/.test(base)) return base.slice(0, -2) + "하라고";
  var stem = base.slice(0, -1);
  if (!stem) return "";
  if (hasBatchim(stem)) return stem + "으라고";
  return stem + "라고";
}

function imperativeOf(entry) {
  if (!entry) return "";
  if (entry.imp) return entry.imp;
  var base = stemBase(entry);
  if (/시키다$/.test(base)) return base.slice(0, -3) + "시켜";
  if (/하다$/.test(base)) return base.slice(0, -2) + "해";
  var stem = base.slice(0, -1);
  if (hasBatchim(stem)) return stem + "어";
  return /아$/.test(stem) ? stem : stem + "어";
}

function finiteOf(entry, modal) {
  if (modal === "would" || modal === "will" || modal === "shall") return modifierOf(entry) + " 것이다";
  if (modal === "can" || modal === "may") return modifierOf(entry) + " 수 있다";
  if (modal === "could" || modal === "might") return modifierOf(entry) + " 수 있었다";
  if (modal === "must") return "반드시 " + presentOf(entry);
  if (modal === "should") return presentOf(entry) + "야 한다";
  if (entry && entry.form === "past") return pastOf(entry);
  return presentOf(entry);
}

function attrOf(tok) {
  if (!tok) return "";
  if (tok.attr) return tok.attr;
  var base = tok.base || "";
  if (/하다$/.test(base)) return base.slice(0, -2) + "한";
  if (/다$/.test(base)) {
    var stem = base.slice(0, -1);
    return hasBatchim(stem) ? stem + "은" : addJong(stem, "ㄴ");
  }
  return tok.ko || "";
}

function predicateOf(tok, past) {
  var base = (tok && (tok.base || tok.ko)) || "";
  if (/하다$/.test(base)) return past ? base.slice(0, -2) + "했다" : base;
  if (past && tok && tok.past) return tok.past;
  return base;
}

function particleFor(key, np) {
  if (key === "in") return /경우|방식|사실|세계|상황|아침|의미/.test(np) ? "에" : "에서";
  if (key === "to" && /사람|독자|비평가|학생|교사|아이|남자|여자|친구|부모|어머니|아버지|형제|자매|소년|소녀|의사|환자|선수|저자|화자|독자층|정치인|입안자|대중|시민|소비자|고객|청중|이들|그들|우리|나|당신|그|그녀|누구|모두/.test(np)) {
    return "에게";
  }
  var map = {
    on: "위에", at: "에", into: "안으로", onto: "위로", with: "와 함께", from: "로부터",
    of: "의", as: "로서", by: "에 의해", for: "위해", about: "에 대해", to: "로",
    through: "통해", over: "위로", under: "아래에", between: "사이에", after: "후에",
    before: "전에", without: "없이", within: "안에", during: "동안", against: "거슬러",
    among: "가운데", across: "가로질러", around: "주위에", behind: "뒤에", beyond: "너머",
    toward: "향해", towards: "향해", until: "까지", till: "까지", since: "이후로",
    despite: "에도 불구하고", near: "가까이에", above: "위에", below: "아래에",
    beside: "옆에", along: "따라", via: "을 거쳐", upon: "위에", inside: "안에", outside: "밖에"
  };
  return map[key] || "";
}

function tokenize(text) {
  var re = /[A-Za-z]+(?:['’][A-Za-z]+)?|\d+|[.,!?;:()\[\]]/g;
  var out = [];
  var match;
  while ((match = re.exec(String(text || "")))) {
    var raw = match[0].replace(/[’‘]/g, "'");
    if (/^[.,!?;:()\[\]]$/.test(raw)) out.push({ key: raw, raw: raw, punct: true, pos: "punct" });
    else out.push({ key: raw.toLowerCase(), raw: raw, punct: false });
  }
  return out;
}

function mergePhrases(rawTokens) {
  var out = [];
  var i;
  for (i = 0; i < rawTokens.length; i += 1) {
    if (rawTokens[i].punct) {
      out.push(rawTokens[i]);
      continue;
    }
    var matched = null;
    var consume = 1;
    var p;
    for (p = 0; p < PHRASES.length; p += 1) {
      var words = PHRASES[p].w;
      if (i + words.length > rawTokens.length) continue;
      var ok = true;
      var k;
      for (k = 0; k < words.length; k += 1) {
        if (rawTokens[i + k].punct || rawTokens[i + k].key !== words[k]) ok = false;
      }
      if (!ok) continue;
      if (!matched || words.length > matched.w.length) {
        matched = PHRASES[p];
        consume = words.length;
      }
    }
    if (matched) {
      out.push({
        key: matched.w.join(" "),
        raw: matched.w.join(" "),
        pos: matched.pos,
        ko: matched.ko || "",
        attr: matched.attr || "",
        base: matched.base || "",
        particle: matched.particle || "",
        punct: false,
        possessive: false
      });
      i += consume - 1;
      continue;
    }
    var parts = CONTRACTIONS[rawTokens[i].key];
    if (parts) {
      parts.forEach(function (part) {
        out.push(resolveRaw({ key: part, raw: part, punct: false }));
      });
      continue;
    }
    out.push(resolveRaw(rawTokens[i]));
  }
  return out;
}

function analyze(text) {
  return mergePhrases(tokenize(text));
}

function contentTokens(tokens) {
  return (tokens || []).filter(function (tok) { return tok && !tok.punct; });
}

function readTitles(tokens, index) {
  var titles = [];
  var i = index;
  var name = "";
  while (i < tokens.length) {
    var tok = tokens[i];
    if (!tok || tok.punct) { i += 1; continue; }
    if (TITLES[tok.key]) { titles.push(TITLES[tok.key]); i += 1; continue; }
    if (tok.key === "and" || tok.key === "or") { i += 1; continue; }
    if (tok.pos === "name" || (tok.raw && /^[A-Z]/.test(tok.raw) && tok.pos !== "pron" && tok.pos !== "det")) {
      name = tok.ko || "";
      i += 1;
      break;
    }
    break;
  }
  if (!titles.length) return { text: "", next: index + 1 };
  if (!name) return { text: titles[0], next: i };
  return {
    text: titles.map(function (title) { return name + " " + title; }).join("와 "),
    next: i
  };
}

function renderParenGroup(tokens) {
  var items = [[]];
  tokens.forEach(function (tok) {
    if (!tok) return;
    if (tok.punct && (tok.raw === "," || tok.raw === ";")) {
      items.push([]);
    } else if (!tok.punct) {
      items[items.length - 1].push(tok);
    }
  });
  var rendered = items.map(function (group) {
    if (!group.length) return "";
    var np = renderNP(group);
    if (np) return np;
    return group.map(function (t) { return glossWord(t.raw || t.key); }).filter(Boolean).join(" ");
  }).filter(Boolean);
  return rendered.length ? "(" + rendered.join(", ") + ")" : "";
}

function renderNP(tokens) {
  var out = [];
  var i;
  for (i = 0; i < tokens.length; i += 1) {
    var tok = tokens[i];
    if (!tok) continue;
    if (tok.punct) {
      if (tok.raw === "(" || tok.raw === "[") {
        var closeChar = tok.raw === "(" ? ")" : "]";
        var innerTokens = [];
        var p = i + 1;
        while (p < tokens.length && !(tokens[p] && tokens[p].punct && tokens[p].raw === closeChar)) {
          innerTokens.push(tokens[p]);
          p += 1;
        }
        var parenKo = renderParenGroup(innerTokens);
        if (parenKo) {
          if (out.length) out[out.length - 1] = out[out.length - 1] + parenKo;
          else out.push(parenKo);
        }
        i = p;
      }
      continue;
    }
    if (TITLES[tok.key]) {
      var got = readTitles(tokens, i);
      if (got.text) out.push(got.text);
      i = got.next - 1;
      continue;
    }
    if (tok.key === "and") { out.push("&"); continue; }
    if (tok.key === "or") { out.push("또는"); continue; }
    if (tok.key === "but") { out.push("그러나"); continue; }
    if (tok.pos === "det") { if (tok.ko) out.push(tok.ko); continue; }
    if (tok.pos === "pron" && tok.poss) {
      var nxt = tokens[i + 1];
      while (nxt && nxt.punct) nxt = tokens[i + 2];
      if (nxt && nxt.pos !== "v" && nxt.pos !== "be" && nxt.pos !== "prep" && nxt.pos !== "conj" && nxt.pos !== "modal") {
        out.push(tok.poss);
        continue;
      }
      out.push(tok.obj || tok.topic || "");
      continue;
    }
    if (tok.possessive && (tok.ko || tok.base)) { out.push((tok.ko || attrOf(tok) || tok.base) + "의"); continue; }
    if (tok.pos === "adj") { out.push(attrOf(tok)); continue; }
    if (tok.pos === "adv" || tok.pos === "disc") { if (tok.ko) out.push(tok.ko); continue; }
    if (tok.key === "left" && tok.alt) { out.push(tok.alt); continue; }
    if (tok.pos === "prep" && tokens[i + 1]) {
      var rest = [];
      var n = i + 1;
      while (n < tokens.length && tokens[n] && (!tokens[n].punct || tokens[n].raw === "(" || tokens[n].raw === ")" || tokens[n].raw === ",") && tokens[n].pos !== "conj" && tokens[n].pos !== "v" && tokens[n].pos !== "be") {
        rest.push(tokens[n]);
        n += 1;
      }
      var inner = renderNP(rest);
      if (tok.particle === "찾아" && inner) out.push(objectParticle(inner) + " 찾아");
      else if (inner) out.push(attachParticle(inner, tok.particle || particleFor(tok.key, inner)));
      if (rest.length) i = n - 1;
      continue;
    }
    if (tok.pos === "v" && (tok.form === "ing" || /ing$/.test(tok.key))) { out.push(ingOf(tok)); continue; }
    if (tok.ko) { out.push(tok.ko); continue; }
    if (tok.pos === "name" && tok.ko) { out.push(tok.ko); continue; }
  }
  return out.join(" ").replace(/(\S) & /g, function (all, prev) {
    return prev + (hasBatchim(prev) ? "과 " : "와 ");
  }).replace(/(?:^|\s)&\s*/g, " 및 ").replace(/\s+/g, " ").trim();
}

function renderSubject(list, ga) {
  if (!list.length) return "";
  if (list[0] && list[0].key === "to" && list[1] && list[1].pos === "v") {
    var obj = renderNP(list.slice(2));
    var core = (obj ? objectParticle(obj) + " " : "") + ingOf(list[1]) + " 것";
    return ga ? subjectParticle(core) : topicParticle(core);
  }
  if (list.length === 1 && list[0].key === "this") return ga ? "이것이" : "이것은";
  if (list.length === 1 && list[0].key === "that") return ga ? "그것이" : "그것은";
  if (list.length === 1 && list[0].pos === "pron") return ga ? (list[0].ga || list[0].topic) : (list[0].topic || list[0].ga);
  var np = renderNP(list);
  if (!np) return "";
  return ga ? subjectParticle(np) : topicParticle(np);
}

function isLexical(tokens, index) {
  var tok = tokens[index];
  if (!tok || tok.punct) return false;
  if (tok.pos !== "v" && tok.pos !== "be") return false;
  if (tok.key === "left") {
    var prev = tokens[index - 1];
    if (prev && (prev.pos === "n" || prev.pos === "name" || prev.pos === "adj")) return false;
  }
  var ahead;
  if (/^(have|has|had|do|does|did)$/.test(tok.key) || tok.pos === "be") {
    for (ahead = index + 1; ahead < tokens.length; ahead += 1) {
      if (!tokens[ahead] || tokens[ahead].punct || tokens[ahead].pos === "adv" || tokens[ahead].key === "not") continue;
      if (tokens[ahead].pos === "v" && tok.pos !== "be") return false;
      if (tok.pos === "be" && tokens[ahead].pos === "v" && (tokens[ahead].form === "ing" || /ing$/.test(tokens[ahead].key))) return false;
      break;
    }
  }
  return true;
}

function verbIndex(tokens) {
  var skipInf = tokens[0] && tokens[0].key === "to" && tokens[1] && tokens[1].pos === "v";
  var candidate = -1;
  var i;
  for (i = 0; i < tokens.length; i += 1) {
    if (skipInf && i < 2) continue;
    if (!isLexical(tokens, i)) continue;
    if (tokens[i].pos === "be") {
      if (i > 0 && tokens[i - 1] && tokens[i - 1].key === "to") continue;
      var hasRest = false;
      var n;
      for (n = i + 1; n < tokens.length; n += 1) {
        if (tokens[n] && !tokens[n].punct) { hasRest = true; break; }
      }
      if (hasRest) return i;
      continue;
    }
    if (candidate < 0) candidate = i;
  }
  return candidate;
}

function peelAttribution(tokens) {
  var i = tokens.length - 1;
  while (i >= 0 && tokens[i].punct) i -= 1;
  if (i < 1 || !SPEECH[tokens[i].key]) return null;
  var subj = tokens[i - 1];
  if (!subj || (subj.pos !== "pron" && subj.pos !== "name")) return null;
  var cut = i - 1;
  if (cut > 0 && tokens[cut - 1].punct && tokens[cut - 1].raw === ",") cut -= 1;
  var main = tokens.slice(0, cut);
  if (!main.some(function (tok) { return tok && !tok.punct; })) return null;
  return { main: main, attr: tokens.slice(i - 1, i + 1) };
}

function purposeFormOf(entry) {
  if (!entry) return "";
  var base = stemBase(entry);
  if (!/다$/.test(base)) return (entry.ko || "") + "기 위해";
  return base.slice(0, -1) + "기 위해";
}

function isPureInfinitive(tokens) {
  var words = contentTokens(tokens);
  if (!(words[0] && (words[0].key === "to" || words[0].key === "in order to" || words[0].key === "so as to") && words[1] && words[1].pos === "v")) return false;
  var peeled = peelAttribution(tokens);
  var body = contentTokens(peeled ? peeled.main : words);
  var i;
  for (i = 2; i < body.length; i += 1) {
    if (body[i].pos === "be" || body[i].pos === "modal" || body[i].pos === "sub" || body[i].pos === "v") return false;
  }
  return true;
}

function translateInfinitive(tokens) {
  var peeled = peelAttribution(tokens);
  var rawSlice = peeled ? peeled.main : tokens;
  var words = contentTokens(rawSlice);
  var leadTok = words[0];
  var verb = words[1];
  var isPurpose = leadTok && (leadTok.key === "in order to" || leadTok.key === "so as to");
  var verbSeen = 0;
  var objTokens = [];
  rawSlice.forEach(function (tok) {
    if (!tok) return;
    if (!tok.punct && verbSeen < 2) {
      verbSeen += 1;
      return;
    }
    if (verbSeen >= 2) objTokens.push(tok);
  });
  var obj = renderNP(objTokens);
  var verbRendered = isPurpose ? purposeFormOf(verb) : modifierOf(verb);
  var head = obj
    ? ((verb && (verb.key === "enter" || /들어가/.test(verb.base || "")))
      ? obj + "에 " + verbRendered
      : objectParticle(obj) + " " + verbRendered)
    : verbRendered;
  if (!peeled) return head;
  var tail = translateClause(peeled.attr);
  return tail ? head + ", " + tail : head;
}

function splitMarks(tokens) {
  var parts = [[]];
  var parenDepth = 0;
  tokens.forEach(function (tok) {
    if (tok && tok.punct) {
      if (tok.raw === "(" || tok.raw === "[") parenDepth += 1;
      else if ((tok.raw === ")" || tok.raw === "]") && parenDepth > 0) parenDepth -= 1;
      if (parenDepth === 0 && (tok.raw === "," || tok.raw === ":")) {
        parts.push([]);
        return;
      }
    }
    parts[parts.length - 1].push(tok);
  });
  return parts.filter(function (part) { return contentTokens(part).length; });
}

function translatePrep(tokens) {
  var words = contentTokens(tokens);
  if (!words.length) return "";
  var prep = words[0];
  var rest = words.slice(1);
  var rawRest = [];
  var seenFirst = false;
  (tokens || []).forEach(function (tok) {
    if (!tok) return;
    if (!seenFirst && !tok.punct) {
      seenFirst = true;
      return;
    }
    if (seenFirst) rawRest.push(tok);
  });
  if (prep.key === "in" && rest[0] && rest[0].key === "how" && rest[1] && rest[1].key === "to" && rest[2] && rest[2].pos === "v") {
    return "어떻게 " + stemBase(rest[2]).replace(/다$/, "") + "는지에";
  }
  if ((prep.key === "of" || prep.particle === "의") && rest[0] && rest[0].pos === "v") {
    var owned = renderNP(rest.slice(1));
    return owned ? objectParticle(owned) + " " + ingOf(rest[0]) : ingOf(rest[0]);
  }
  if (prep.particle === "찾아") {
    var sought = renderNP(rawRest.length ? rawRest : rest);
    return sought ? objectParticle(sought) + " 찾아" : "찾아";
  }
  var np = renderNP(rawRest.length ? rawRest : rest);
  if (!np) return prep.ko || "";
  return attachParticle(np, prep.particle || particleFor(prep.key, np));
}

function renderBe(verb, objTokens) {
  var past = !!(verb && (verb.form === "past" || /^(was|were|been)$/.test(verb.key)));
  var inf = -1;
  var i;
  for (i = 0; i < objTokens.length; i += 1) {
    if (objTokens[i].key === "to" && objTokens[i + 1] && (objTokens[i + 1].pos === "v" || objTokens[i + 1].pos === "be")) {
      inf = i;
      break;
    }
  }
  if (inf >= 0 && objTokens[inf + 1].pos === "v") {
    var ads = [];
    objTokens.slice(0, inf).forEach(function (tok) {
      if (tok.ko && (tok.pos === "adv" || tok.pos === "disc")) ads.push(tok.ko);
    });
    var rest = renderNP(objTokens.slice(inf + 2));
    var core = (rest ? rest + "에 " : "") + ingOf(objTokens[inf + 1]) + " 것이다";
    return ads.concat([core]).join(" ");
  }
  if (inf >= 0 && objTokens[inf + 1].pos === "be") {
    var lead = [];
    objTokens.slice(0, inf).forEach(function (tok) {
      if (tok.ko) lead.push(tok.ko);
    });
    var complement = renderNP(objTokens.slice(inf + 2));
    return lead.concat([complement ? complement + "인 것이다" : "인 것이다"]).join(" ");
  }
  var intens = [];
  var cursor = 0;
  while (cursor < objTokens.length && objTokens[cursor].pos === "adv") {
    if (objTokens[cursor].ko) intens.push(objTokens[cursor].ko);
    cursor += 1;
  }
  if (objTokens[cursor] && objTokens[cursor].pos === "adj") {
    return intens.concat([predicateOf(objTokens[cursor], past)]).join(" ");
  }
  if (objTokens.length === 1 && objTokens[0].key === "why") return "이유이다";
  var np = renderNP(objTokens);
  if (!np) return past ? "이었다" : "이다";
  return np + (past ? (hasBatchim(np) ? "이었다" : "였다") : "이다");
}

function nounOnly(conj, words, source) {
  if (!words.length) return conj || "";
  var onlyAdv = words.every(function (tok) { return tok.pos === "adv" || tok.pos === "disc"; });
  if (onlyAdv) return [conj].concat(words.map(function (tok) { return tok.ko; })).filter(Boolean).join(" ");
  var trailingAdv = [];
  var coreWords = words.slice();
  while (coreWords.length && (coreWords[coreWords.length - 1].pos === "adv" || coreWords[coreWords.length - 1].pos === "disc")) {
    var advTok = coreWords.pop();
    if (advTok.ko) trailingAdv.unshift(advTok.ko);
  }
  var np = renderNP(coreWords);
  if (!np) return [conj].concat(trailingAdv).filter(Boolean).join(" ");
  var marked = /^[A-Z]/.test(String(source || "").trim()) ? topicParticle(np) : objectParticle(np);
  return [conj, marked].concat(trailingAdv).filter(Boolean).join(" ");
}

function translateClause(tokens, source) {
  var rawTokens = (tokens || []).slice();
  var words = contentTokens(rawTokens);
  if (!words.length) return "";
  var conj = "";
  if (words[0].pos === "conj") {
    conj = words[0].ko;
    words = words.slice(1);
    while (rawTokens.length && rawTokens[0].punct) rawTokens.shift();
    if (rawTokens.length && rawTokens[0].pos === "conj") rawTokens.shift();
  }
  var sub = "";
  if (words[0] && words[0].pos === "sub") {
    sub = words[0].key;
    words = words.slice(1);
    while (rawTokens.length && rawTokens[0].punct) rawTokens.shift();
    if (rawTokens.length && rawTokens[0].pos === "sub") rawTokens.shift();
  }
  if ((words[0] && (words[0].key === "who" || words[0].key === "which"))) {
    var relWords = words.slice(1);
    var relVerb = verbIndex(relWords);
    if (relVerb >= 0) {
      var relObj = renderNP(relWords.slice(relVerb + 1));
      return [relObj ? objectParticle(relObj) : "", ingOf(relWords[relVerb]) + (words[0].key === "which" ? " 것" : " 사람")].filter(Boolean).join(" ");
    }
  }
  var vAt = verbIndex(words);
  if (vAt < 0) return nounOnly(conj, rawTokens, source);
  var rawVAt = verbIndex(rawTokens);
  var before = rawVAt >= 0 ? rawTokens.slice(0, rawVAt) : words.slice(0, vAt);
  var verb = rawVAt >= 0 ? rawTokens[rawVAt] : words[vAt];
  var after = rawVAt >= 0 ? rawTokens.slice(rawVAt + 1) : words.slice(vAt + 1);
  var front = [];
  var pre = [];
  var subject = [];
  var modals = [];
  var parenDepth = 0;
  before.forEach(function (tok) {
    if (!tok) return;
    if (tok.punct) {
      if (tok.raw === "(" || tok.raw === "[") parenDepth += 1;
      else if ((tok.raw === ")" || tok.raw === "]") && parenDepth > 0) parenDepth -= 1;
      subject.push(tok);
      return;
    }
    if (tok.key === "not") return;
    if (tok.pos === "modal") { modals.push(tok.key === "cannot" ? "can" : tok.key); return; }
    if (tok.pos === "disc" && parenDepth === 0) { if (tok.ko) front.push(tok.ko); return; }
    if (tok.pos === "adv" && parenDepth === 0) { if (tok.ko) pre.push(tok.ko); return; }
    subject.push(tok);
  });
  var obj = [];
  after.forEach(function (tok, index) {
    if (!tok) return;
    if (tok.punct) {
      obj.push(tok);
      return;
    }
    var rest = after.slice(index + 1).some(function (item) { return item && !item.punct && item.pos !== "adv" && item.pos !== "disc"; });
    if (!rest && (tok.pos === "adv" || tok.pos === "disc")) {
      if (tok.pos === "disc" && tok.ko) front.push(tok.ko);
      else if (tok.ko) pre.push(tok.ko);
      return;
    }
    obj.push(tok);
  });
  var useGa = sub === "when" || sub === "if" || sub === "while" || sub === "because";
  var subjectText = renderSubject(subject, useGa);
  var objectText = "";
  var verbText = "";
  if ((/^appear/.test(verb.key) || /^seem/.test(verb.key)) && obj[0] && obj[0].key === "to" && obj[1] && obj[1].pos === "be") {
    var seemed = renderNP(obj.slice(2));
    verbText = seemed ? seemed + "인 것처럼 보인다" : "것처럼 보인다";
  } else if (verb.pos === "be" && obj[0] && obj[0].key === "why") {
    var whyWords = obj.slice(1);
    var whyVerb = verbIndex(whyWords);
    if (whyVerb >= 0) {
      var whySub = renderSubject(whyWords.slice(0, whyVerb), true);
      var whySaid = presentOf(whyWords[whyVerb]);
      if (/한다$/.test(whySaid)) whySaid = whySaid.slice(0, -2) + "한다는 이유이다";
      verbText = [whySub, whySaid].filter(Boolean).join(" ");
    } else verbText = renderBe(verb, obj);
  } else if (verb.pos === "be") {
    verbText = renderBe(verb, obj);
  } else if (!conj && !subjectText && !modals.length && verb.form !== "past" && verb.form !== "present" && verb.form !== "ing") {
    objectText = renderNP(obj);
    if (objectText) objectText = objectParticle(objectText);
    verbText = imperativeOf(verb);
  } else {
    if (obj[0] && obj[0].key === "to" && obj[1] && obj[1].pos === "v") {
      var infObj = renderNP(obj.slice(2));
      objectText = (infObj ? objectParticle(infObj) + " " : "") + modifierOf(obj[1]);
    } else if (/^(make|makes|made|keep|keeps|kept|find|finds|found|consider|considers|considered|leave|leaves|left)$/.test(verb.key) && obj.length >= 2 && obj[obj.length - 1].pos === "adj") {
      var ocAdj = obj[obj.length - 1];
      var ocTarget = renderNP(obj.slice(0, -1));
      var ocBase = ocAdj.base || ocAdj.ko || "";
      var ocAdv = /하다$/.test(ocBase) ? ocBase.slice(0, -2) + "하게" : (/다$/.test(ocBase) ? ocBase.slice(0, -1) + "게" : (ocAdj.attr || ocBase) + "게");
      objectText = [ocTarget ? (/([을를이가은는])$/.test(ocTarget) ? ocTarget : objectParticle(ocTarget)) : "", ocAdv].filter(Boolean).join(" ");
    } else {
      var np = renderNP(obj);
      objectText = np ? (/([을를이가은는])$/.test(np) ? np : objectParticle(np)) : "";
    }
    var modal = modals.length ? modals[modals.length - 1] : "";
    if ((sub === "when" || sub === "while") && !modal) verbText = modifierOf(verb) + " 때";
    else verbText = finiteOf(verb, modal);
  }
  var lead = [];
  if (conj) lead.push(conj);
  if (sub === "although" || sub === "though") lead.push("비록");
  else if (sub === "if") lead.push("만약");
  else if (sub === "because") lead.push("왜냐하면");
  return lead.concat(front).concat([subjectText, objectText]).concat(pre).concat([verbText]).filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
}

function startsWithPrep(tokens) {
  var words = contentTokens(tokens);
  return !!(words[0] && words[0].pos === "prep");
}

function hasFiniteAfterPrep(tokens) {
  var words = contentTokens(tokens);
  var i;
  for (i = 1; i < words.length; i += 1) {
    if (words[i - 1] && words[i - 1].key === "to" && words[i].pos === "v") continue;
    if (words[i].pos === "be") return true;
    if (words[i].pos === "v" && words[i].form !== "ing") return true;
  }
  return false;
}

function pastAttr(entry) {
  if (!entry) return "";
  if (entry.pp) return entry.pp;
  if (entry.alt && entry.key === "left") return entry.alt;
  var base = stemBase(entry);
  if (/하다$/.test(base) && (entry.form === "past" || /ed$/.test(entry.key || ""))) return base.slice(0, -2) + "한";
  return "";
}

function renderRelativeNP(tokens) {
  var words = contentTokens(tokens);
  var thatAt = -1;
  var i;
  for (i = 0; i < words.length; i += 1) {
    if (i > 0 && /^(that|which|who)$/.test(words[i].key)) { thatAt = i; break; }
  }
  if (thatAt > 0) {
    var noun = renderNP(words.slice(0, thatAt));
    var rel = words.slice(thatAt + 1);
    var relAt = verbIndex(rel);
    if (noun && relAt >= 0) return (pastAttr(rel[relAt]) || ingOf(rel[relAt])) + " " + noun;
  }
  var nounAt = -1;
  for (i = 0; i < words.length; i += 1) {
    if (words[i].pos === "n" || words[i].pos === "name") nounAt = i;
  }
  if (nounAt >= 0 && nounAt < words.length - 1) {
    var mods = [];
    for (i = nounAt + 1; i < words.length; i += 1) {
      var tok = words[i];
      if (tok.alt) mods.push(tok.alt);
      else if (tok.pos === "adj") mods.push(attrOf(tok));
      else if (tok.pos === "v") mods.push(pastAttr(tok) || ingOf(tok));
      else if (tok.ko) mods.push(tok.ko);
    }
    mods = mods.filter(Boolean);
    if (mods.length) return mods.reverse().join(" ") + " " + renderNP(words.slice(0, nounAt + 1));
  }
  return renderNP(words);
}

function translateTokens(tokens, source) {
  if (!contentTokens(tokens).length) return "";
  if (isPureInfinitive(tokens)) return translateInfinitive(tokens);
  var words = contentTokens(tokens);
  if (startsWithPrep(tokens)) {
    var last = words[words.length - 1];
    var prev = words[words.length - 2];
    if (last && last.pos === "v" && last.form !== "ing" && prev && prev.key !== "to" && words.length > 2) {
      return [translatePrep(words.slice(0, -1)), finiteOf(last, "")].filter(Boolean).join(" ");
    }
    if (!hasFiniteAfterPrep(tokens)) return translatePrep(tokens);
  }
  return translateClause(tokens, source);
}

function translateChunk(text) {
  var tokens = analyze(text);
  if (!contentTokens(tokens).length) return "";
  if (isPureInfinitive(tokens) || peelAttribution(tokens)) return translateTokens(tokens, text);
  var parts = splitMarks(tokens);
  if (parts.length >= 2) {
    return parts.map(function (part) {
      if (startsWithPrep(part) && !hasFiniteAfterPrep(part)) return translatePrep(part);
      if (contentTokens(part).some(function (tok) { return /^(that|who|which)$/.test(tok.key); }) || verbIndex(contentTokens(part)) < 0) return renderRelativeNP(part);
      return translateTokens(part, "");
    }).filter(Boolean).join(", ");
  }
  return translateTokens(tokens, text);
}

var QUOTE_PHRASES = [
  ["s'il vous plait", "부탁합니다"],
  ["au revoir", "안녕히 가세요"],
  ["merci beaucoup", "대단히 감사합니다"],
  ["buenos dias", "좋은 아침입니다"],
  ["buenas noches", "안녕히 주무세요"],
  ["buenas tardes", "안녕하세요"],
  ["guten morgen", "좋은 아침입니다"],
  ["guten abend", "안녕하세요"],
  ["guten tag", "안녕하세요"],
  ["good morning", "좋은 아침입니다"],
  ["good evening", "안녕하세요"],
  ["good afternoon", "안녕하세요"],
  ["good night", "안녕히 주무세요"],
  ["thank you", "감사합니다"],
  ["excuse me", "실례합니다"],
  ["bonjour", "안녕하세요"],
  ["bonsoir", "안녕하세요"],
  ["salut", "안녕"],
  ["merci", "감사합니다"],
  ["hola", "안녕하세요"],
  ["adios", "안녕히 가세요"],
  ["gracias", "감사합니다"],
  ["ciao", "안녕"],
  ["grazie", "감사합니다"],
  ["danke", "감사합니다"],
  ["bitte", "부탁합니다"],
  ["konnichiwa", "안녕하세요"],
  ["arigato", "감사합니다"],
  ["hello", "안녕하세요"],
  ["hi", "안녕"],
  ["goodbye", "안녕히 가세요"],
  ["thanks", "감사합니다"],
  ["welcome", "환영합니다"],
  ["sorry", "미안합니다"],
  ["oui", "예"],
  ["non", "아니요"]
];
var QUOTE_TITLES = {
  mister: "씨", mr: "씨", monsieur: "씨", herr: "씨", senor: "씨", sir: "경",
  mrs: "부인", madame: "부인", frau: "부인", senora: "부인",
  ms: "양", miss: "양", mademoiselle: "양",
  dr: "박사", prof: "교수"
};

function foldLatin(text) {
  return String(text || "").toLowerCase().replace(/[’‘]/g, "'")
    .replace(/[àáâãäå]/g, "a").replace(/[èéêë]/g, "e").replace(/[ìíîï]/g, "i")
    .replace(/[òóôõö]/g, "o").replace(/[ùúûü]/g, "u").replace(/ñ/g, "n").replace(/ç/g, "c").replace(/ß/g, "ss");
}

function keepLatinToken(word) {
  if (/^[A-Z]{1,6}$/.test(word)) return true;
  if (/^[A-Z](?:\.[A-Z])+\.?$/.test(word)) return true;
  if (/^[A-Z]$/.test(word)) return true;
  if (/^[A-Z][A-Za-zÀ-ÖØ-öø-ÿ'’.-]*$/.test(word)) {
    var key = foldLatin(word);
    if (LEX[key] || QUOTE_TITLES[key] || NAMES[key]) return false;
    var known = QUOTE_PHRASES.some(function (row) { return row[0] === key; });
    if (known) return false;
    return true;
  }
  return false;
}

function stripLooseLatin(text) {
  return String(text || "")
    .replace(/[A-Za-zÀ-ÖØ-öø-ÿ]+(?:['’][A-Za-zÀ-ÖØ-öø-ÿ]+)*/g, function (word) {
      return keepLatinToken(word) ? word : " ";
    })
    .replace(/\s+/g, " ")
    .replace(/\s+,/g, ",")
    .replace(/,(?=\S)/g, ", ")
    .trim();
}

function scanQuoteTokens(text) {
  var re = /[A-Za-zÀ-ÖØ-öø-ÿ]+(?:['’][A-Za-zÀ-ÖØ-öø-ÿ]+)?|\d+|[.,!?;:]/g;
  var out = [];
  var match;
  while ((match = re.exec(String(text || "")))) {
    var raw = match[0].replace(/[’‘]/g, "'");
    if (/^[.,!?;:]$/.test(raw)) out.push({ raw: raw, punct: true, key: raw });
    else out.push({ raw: raw, punct: false, key: foldLatin(raw) });
  }
  return out;
}

function needsQuoteRescue(text) {
  var words = String(text || "").match(/[A-Za-zÀ-ÖØ-öø-ÿ]+(?:['’][A-Za-zÀ-ÖØ-öø-ÿ]+)*/g) || [];
  return words.some(function (word) {
    var key = foldLatin(word);
    if (QUOTE_TITLES[key]) return true;
    if (QUOTE_PHRASES.some(function (row) { return row[0] === key; })) return true;
    if (/^(a|an|the)$/.test(key)) return false;
    if (LEX[key] || NAMES[key]) return false;
    if (morphology(key)) return false;
    return true;
  });
}

function quotePhraseAt(tokens, index) {
  var best = null;
  QUOTE_PHRASES.forEach(function (row) {
    var parts = row[0].split(" ");
    if (index + parts.length > tokens.length) return;
    var ok = parts.every(function (part, offset) {
      return tokens[index + offset] && !tokens[index + offset].punct && tokens[index + offset].key === part;
    });
    if (ok && (!best || parts.length > best.len)) best = { len: parts.length, ko: row[1] };
  });
  return best;
}

function quoteNameAt(tokens, index) {
  var tok = tokens[index];
  if (!tok || tok.punct) return null;
  if (NAMES[tok.key]) return { text: NAMES[tok.key], next: index + 1 };
  if (/^[A-Z]{2,6}$/.test(tok.raw)) return { text: tok.raw, next: index + 1 };
  if (/^[A-Z][a-zÀ-ÖØ-öø-ÿ'’.-]+$/.test(tok.raw)) return { text: tok.raw, next: index + 1 };
  if (/^[A-Z]$/.test(tok.raw)) {
    var text = tok.raw;
    var i = index + 1;
    var sawMore = false;
    while (i < tokens.length) {
      if (tokens[i].punct && tokens[i].raw === ".") {
        text += ".";
        i += 1;
        continue;
      }
      if (/^[A-Z]$/.test(tokens[i].raw)) {
        text += tokens[i].raw;
        sawMore = true;
        i += 1;
        continue;
      }
      break;
    }
    if (sawMore || /^[A-Z]$/.test(tok.raw)) return { text: text.replace(/\.$/, ""), next: sawMore ? i : index + 1 };
  }
  return null;
}

function glossOrKeep(tok) {
  if (!tok) return "";
  if (tok.punct) return tok.raw;
  if (QUOTE_TITLES[tok.key]) return QUOTE_TITLES[tok.key];
  var phrase = QUOTE_PHRASES.filter(function (row) { return row[0] === tok.key; })[0];
  if (phrase) return phrase[1];
  if (NAMES[tok.key]) return NAMES[tok.key];
  var hit = LEX[tok.key] || morphology(tok.key);
  if (hit) {
    if (hit.pos === "pron") return hit.topic || hit.ko || tok.raw;
    if (hit.pos === "be") return "이다";
    if (hit.pos === "v") return hit.form === "past" ? (hit.past || hit.base || tok.raw) : (hit.base || hit.ko || tok.raw);
    if (hit.pos === "adj") return hit.attr || hit.ko || tok.raw;
    if (hit.ko) return hit.ko;
  }
  return tok.raw;
}

function translateQuoteText(text) {
  var tokens = scanQuoteTokens(text);
  if (!tokens.length) return "";
  if (!needsQuoteRescue(text)) return polish(translateChunk(text), text);
  var out = [];
  var span = [];
  function pushPiece(piece) {
    if (!piece) return;
    out.push(piece);
  }
  function flushSpan() {
    if (!span.length) return;
    var src = span.map(function (tok) { return tok.raw; }).join(" ");
    var ko = stripLooseLatin(translateChunk(src));
    var missing = span.some(function (tok) {
      if (/^(a|an|the)$/.test(tok.key)) return false;
      if (ko && ko.indexOf(tok.raw) >= 0) return false;
      var gloss = glossOrKeep(tok);
      return !(gloss && ko && ko.indexOf(gloss) >= 0);
    });
    if (ko && !missing) pushPiece(ko);
    else span.forEach(function (tok) { pushPiece(glossOrKeep(tok)); });
    span = [];
  }
  var i;
  for (i = 0; i < tokens.length; i += 1) {
    var tok = tokens[i];
    if (tok.punct) {
      flushSpan();
      pushPiece(tok.raw);
      continue;
    }
    var phrase = quotePhraseAt(tokens, i);
    if (phrase) {
      flushSpan();
      pushPiece(phrase.ko);
      i += phrase.len - 1;
      continue;
    }
    if (QUOTE_TITLES[tok.key]) {
      var nameAt = i + 1;
      while (tokens[nameAt] && tokens[nameAt].punct && tokens[nameAt].raw === ".") nameAt += 1;
      var name = quoteNameAt(tokens, nameAt);
      flushSpan();
      if (name) {
        pushPiece(name.text + " " + QUOTE_TITLES[tok.key]);
        i = name.next - 1;
      } else pushPiece(QUOTE_TITLES[tok.key]);
      continue;
    }
    span.push(tok);
  }
  flushSpan();
  var textOut = "";
  out.forEach(function (piece) {
    if (/^[.,!?;:]$/.test(piece)) textOut = textOut.replace(/\s+$/, "") + piece;
    else textOut += (textOut && !/[\s(]$/.test(textOut) ? " " : "") + piece;
  });
  return textOut.replace(/\s+/g, " ").replace(/\s+,/g, ",").replace(/,(?=\S)/g, ", ").trim();
}

function polish(ko, source) {
  var text = stripLooseLatin(ko);
  text = text.replace(/[.!?…]+$/g, "").trim();
  if (/,\s*$/.test(String(source || "")) && text && !/,\s*$/.test(text)) text += ",";
  return text;
}

function isSpeechLead(text) {
  var words = contentTokens(analyze(text));
  return !!(words.length && SPEECH[words[words.length - 1].key]);
}

function renderSpeech(leading, quoteText) {
  var words = contentTokens(analyze(leading));
  var speech = words.pop();
  var subject = renderSubject(words, false);
  var quoteWords = contentTokens(analyze(quoteText));
  var please = quoteWords.some(function (tok) { return tok.key === "please"; });
  var verb = null;
  var hasSubject = false;
  quoteWords.forEach(function (tok) {
    if (tok.pos === "pron" && !tok.poss && tok.key !== "please") hasSubject = true;
    if (!verb && tok.pos === "v") verb = tok;
  });
  var said = speech && speech.form === "past" ? pastOf(speech) : presentOf(speech);
  var quoted = "";
  if (needsQuoteRescue(quoteText)) {
    quoted = translateQuoteText(quoteText).replace(/[.!?…]+$/g, "");
    if (quoted && !/(라고|다고)$/.test(quoted)) quoted += "라고";
  } else if (verb && !hasSubject) quoted = (please ? "제발 " : "") + quotative(verb);
  else quoted = polish(translateChunk(quoteText), quoteText).replace(/다$/, "다고");
  return [subject, quoted, said].filter(Boolean).join(" ");
}

function koreanChunkCompute(text) {
  var raw = String(text || "").trim();
  if (!raw) return "그 부분";
  if (!/["“”]/.test(raw)) return polish(translateChunk(raw), raw) || "그 부분";
  var bits = raw.split(/(["“][^"”]*["”])/);
  var leading = "";
  var trailing = "";
  var quotes = [];
  bits.forEach(function (bit) {
    if (!bit || !String(bit).trim()) return;
    if (/^["“]/.test(bit)) quotes.push(bit.replace(/^["“]|["”]$/g, "").trim());
    else if (!quotes.length) leading += bit;
    else trailing += bit;
  });
  var quoteText = quotes.join(" ");
  if (leading.trim() && isSpeechLead(leading)) return stripLooseLatin(renderSpeech(leading, quoteText)) || "그 부분";
  var quoteKo = quoteText ? translateQuoteText(quoteText) : "";
  var trailKo = trailing.trim() ? polish(translateChunk(trailing), trailing) : "";
  var leadKo = leading.trim() ? polish(translateChunk(leading), leading) : "";
  var parts = [];
  if (leadKo) parts.push(leadKo);
  if (quoteKo && trailKo) {
    var gap = /[.!?…]$/.test(quoteKo) ? " " : ", ";
    parts.push(quoteKo + gap + trailKo);
  } else {
    if (quoteKo) parts.push(quoteKo);
    if (trailKo) parts.push(trailKo);
  }
  return stripLooseLatin(parts.join(", ")).replace(/[.!?…]+$/g, "").trim() || "그 부분";
}

function koreanChunk(text) {
  var key = String(text || "").trim();
  if (koreanMemo.has(key)) return koreanMemo.get(key);
  return remember(koreanMemo, key, koreanChunkCompute(key));
}

function sanitizeKoreanChunk(text) {
  return stripLooseLatin(text).replace(/\s+([.,!?;:])/g, "$1").trim();
}

function chunksAreKorean(list, count) {
  if (!list || list.length !== count) return false;
  return list.every(function (part) {
    var text = String(part || "").trim();
    return /[가-힣]/.test(text) && !/[A-Za-z]/.test(text);
  });
}

function literalSentence(sentence) {
  var glossed = String(sentence || "").split(/(\s+)/).map(function (part) {
    if (!/[A-Za-z]/.test(part)) return part;
    var core = part.replace(/^[^A-Za-z']+|[^A-Za-z']+$/g, "");
    var gloss = glossWord(core);
    if (!gloss || gloss === core) return part;
    return part.replace(core, gloss);
  }).join("").replace(/\s+/g, " ").trim();
  return glossed || sentence;
}

function freeSentence(sentence) {
  var focus = contentWords(sentence).slice(0, 4).map(glossWord).join(", ") || "이 문장의 세부";
  var text = String(sentence || "");
  if (/^although\b|^though\b/i.test(text)) return "양보로 시작합니다. 앞 절의 초점은 " + focus + "이고, 쉼표 뒤가 본주장입니다.";
  if (/^this is why\b/i.test(text)) return "앞 내용이 이유입니다. 여기서의 결론은 " + focus + "입니다.";
  if (/^what\b/i.test(text)) return "겉으로 보이는 것과 실제 주장이 다릅니다. 초점은 " + focus + "입니다.";
  if (/^to\s+[a-z]/i.test(text)) return "to부정사가 주어입니다. 핵심은 " + focus + "입니다.";
  if (/^readers?\b/i.test(text)) return "독자의 읽기 태도를 지적합니다. 놓치는 대상은 " + focus + "입니다.";
  if (/^a\s+/i.test(text)) return "구체적인 예를 듭니다. 핵심 소재는 " + focus + "입니다.";
  return "이 문장의 초점은 " + focus + "입니다.";
}

function structureOf(sentence) {
  var text = String(sentence || "");
  if (/^although\b|^though\b|,?\s+but\b/i.test(text)) {
    return { label: "양보와 본동사", explanation: "Although나 though가 이끄는 절은 양보입니다. 쉼표 뒤의 절에 글쓴이의 본주장이 있습니다." };
  }
  if (/^to\s+[a-z]/i.test(text)) {
    return { label: "to부정사 주어", explanation: "문두의 to부정사구가 주어입니다. is already to 뒤에는 그 행위의 결과가 옵니다." };
  }
  if (/^what\b/i.test(text)) {
    return { label: "명사절 주어", explanation: "What으로 시작하는 절 전체가 주어입니다. 동사 is 뒤에서 그 주어를 다시 정의합니다." };
  }
  if (/not only\b/i.test(text)) {
    return { label: "not only A but B", explanation: "not only 다음이 앞 정보이고 but 다음이 글쓴이가 더 밀고 싶은 정보입니다." };
  }
  if (/who\b|which\b|that\b/i.test(text)) {
    return { label: "관계절", explanation: "관계절은 앞의 명사를 한정합니다. 수식 덩어리를 접으면 본동사가 보입니다." };
  }
  return { label: "본동사와 수식", explanation: "수식어를 잠시 접고 주어 다음의 동사를 먼저 잡으면 문장 뼈대가 보입니다." };
}

function guessPos(word) {
  var key = String(word || "").toLowerCase();
  if (/ly$/.test(key)) return "부사";
  if (/^(treat|perform|train|look|establish|rush|miss|begin|notice|enter|appear|gather|tell|stop|search)$/.test(key)) return "동사";
  if (/^(mere|single|concrete|demanding|literary|moral|quiet|repeated|unexpected|close|opening|cracked)$/.test(key)) return "형용사";
  return "명사";
}

function flowChunks(sentences) {
  var pieces = sentences.slice();
  sentences.forEach(function (sentence) {
    String(sentence || "").split(/\s+[—–]\s+|;\s+/).forEach(function (part) {
      var bit = part.trim();
      if (bit.length > 28 && pieces.indexOf(bit) === -1) pieces.push(bit);
    });
  });
  var unique = [];
  pieces.forEach(function (item) {
    if (!item || unique.indexOf(item) !== -1) return;
    unique.push(item);
  });
  var index = 0;
  while (unique.length < 4) {
    unique.push(sentences[index % sentences.length] || DEMO_PASSAGE);
    index += 1;
    if (index > 8) break;
  }
  return unique;
}

function localSource(passage, hasImage) {
  var text = analysisPassage(passage);
  if (text.length >= 40) return { text: text, fromImage: false };
  return { text: DEMO_PASSAGE, fromImage: Boolean(hasImage) };
}

function splitSentences(text) {
  var parts = segmentSentences(text);
  return parts.length ? parts : [String(text || "").trim() || DEMO_PASSAGE];
}

function contentWords(text) {
  var words = String(text || "").match(/\b[A-Za-z][A-Za-z'-]{3,}\b/g) || [];
  var skip = { that: 1, this: 1, with: 1, from: 1, have: 1, were: 1, been: 1, they: 1, their: 1, which: 1, when: 1, where: 1, what: 1, into: 1, about: 1, after: 1, before: 1, there: 1, these: 1, those: 1, would: 1, could: 1, should: 1, only: 1 };
  var unique = [];
  words.forEach(function (word) {
    var key = word.toLowerCase();
    if (skip[key]) return;
    if (unique.some(function (item) { return item.toLowerCase() === key; })) return;
    unique.push(word);
  });
  ["attention", "meaning", "reader", "detail", "passage"].forEach(function (word) {
    if (unique.length >= 8) return;
    if (!unique.some(function (item) { return item.toLowerCase() === word; })) unique.push(word);
  });
  return unique;
}

function rotate(list, count) {
  var shift = list.length ? count % list.length : 0;
  return list.slice(shift).concat(list.slice(0, shift));
}

function sentenceWith(word, sentences) {
  var found = sentences.filter(function (sentence) {
    return new RegExp("\\b" + String(word).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b", "i").test(sentence);
  })[0];
  return found || sentences[0] || "";
}

function setTaskProgress(done, total) {
  var bar = document.getElementById("task-progress-bar");
  if (bar) bar.style.width = (total ? Math.round((done / total) * 100) : 0) + "%";
  if (els.resultMeta && total) {
    els.resultMeta.textContent = "문장을 나누고 있습니다… " + done + "/" + total;
  }
}

async function buildMockAsync(task, passage, hasImage) {
  await yieldToUi();
  if (task !== "translate") return buildMock(task, passage, hasImage);
  console.warn("API 문장 쌍이 없어 브라우저 직독직해를 표시합니다");
  var source = localSource(passage, hasImage);
  var sentences = splitSentences(source.text);
  var rows = [];
  var index = 0;
  while (index < sentences.length) {
    rows.push(localSentenceRow(sentences[index]));
    index += 1;
    setTaskProgress(index, sentences.length);
    await yieldToUi();
  }
  return {
    demo: true,
    engine: "local",
    transcript: source.fromImage ? source.text : "",
    sentences: rows
  };
}

function buildMock(task, passage, hasImage) {
  var source = localSource(passage, hasImage);
  var sentences = splitSentences(source.text);
  var words = contentWords(source.text);
  var transcript = source.fromImage ? source.text : "";
  var demo = true;
  if (task === "summary") {
    var picked = sentences.slice(0, 3);
    var topic = contentWords(source.text).slice(0, 3).map(glossWord).filter(Boolean).join(", ") || "지문의 중심 내용";
    var core = toSingleSentence("이 글은 " + topic + "을 주제로 하여 지문 전체의 중심 주장을 전개한다");
    return {
      demo: demo,
      transcript: transcript,
      title: glossWord(words[0] || "passage"),
      gist: core,
      summary: core,
      points: picked.map(function (sentence) {
        return { en: sentence, ko: toSingleSentence(freeSentence(sentence)) };
      }),
      main_idea_en: toSingleSentence("The passage develops one central claim about " + (words[0] || "the topic") + ".")
    };
  }
  if (task === "annotate") {
    var seen = {};
    var structures = [];
    sentences.forEach(function (sentence) {
      var info = structureOf(sentence);
      if (seen[info.label] || structures.length >= 3) return;
      seen[info.label] = true;
      structures.push({
        excerpt: sentence,
        label: info.label,
        explanation: info.explanation,
        paraphrase: freeSentence(sentence)
      });
    });
    if (!structures.length) {
      structures.push({
        excerpt: sentences[0],
        label: "본동사와 수식",
        explanation: "수식어를 접고 주어 다음의 동사를 먼저 잡습니다.",
        paraphrase: freeSentence(sentences[0])
      });
    }
    return {
      demo: demo,
      transcript: transcript,
      structures: structures,
      vocabulary: words.slice(0, 6).map(function (word) {
        var gloss = glossWord(word);
        return {
          word: word,
          pos: guessPos(word),
          meaning: gloss === word ? "이 지문에서 내용을 실어 나르는 말" : gloss,
          context: sentenceWith(word, sentences)
        };
      })
    };
  }
  if (task === "transform") {
    var gradeProfile = GRADE_LEVELS[selectedGradeLevel] || GRADE_LEVELS.G3;
    var firstSent = sentences[0] || DEMO_PASSAGE;
    var secondSent = sentences[1] || firstSent;
    var targetSentence = sentences[sentences.length - 1] || firstSent;
    var targetChunks = chunkParts(targetSentence);
    var blankIdx = targetChunks.length > 1 ? targetChunks.length - 1 : 0;
    var rawTargetPhrase = targetChunks[blankIdx] || targetSentence;
    var targetPhrase = rawTargetPhrase.replace(/[.!?]+$/, "").trim();
    var phraseWords = targetPhrase.split(/\s+/).filter(Boolean);
    if (phraseWords.length < 3 && targetSentence.split(/\s+/).length >= 5) {
      var allW = targetSentence.replace(/[.!?]+$/, "").trim().split(/\s+/);
      targetPhrase = allW.slice(Math.max(0, allW.length - 4)).join(" ");
    }
    var blankSentence = targetSentence.indexOf(targetPhrase) >= 0
      ? targetSentence.replace(targetPhrase, "________")
      : (targetSentence.replace(/[.!?]+$/, "") + ", which ultimately leads to ________.");
    var blankPassage = sentences.map(function (s, idx) {
      return idx === (sentences.length - 1) ? blankSentence : s;
    }).join(" ");
    var keyTerm = words[0] || "cultural value";
    var secondTerm = words[1] || "public engagement";
    var keyTermKo = glossWord(keyTerm);
    var secondTermKo = glossWord(secondTerm);
    var firstSentKo = sanitizeKoreanChunk(koreanChunk(firstSent)) || ("'" + keyTerm + "'의 핵심 작용을 제시하는 첫 문장");
    var targetPhraseKo = sanitizeKoreanChunk(koreanChunk(targetPhrase)) || ("'" + targetPhrase + "'의 핵심 의미");
    var blankOptions = [
      "ignoring the broader impact of " + keyTerm + " on society",
      "limiting long-term investment in " + secondTerm + " initiatives",
      targetPhrase,
      "replacing core " + keyTerm + " principles with short-term trends",
      "separating " + keyTerm + " outcomes from policy considerations"
    ];
    var chunks = flowChunks(sentences);
    var chunk0Ko = sanitizeKoreanChunk(koreanChunk(chunks[0])) || "도입부 핵심 내용";
    var chunk1Ko = sanitizeKoreanChunk(koreanChunk(chunks[1])) || "핵심 소재의 구체적 전개";
    var chunk2Ko = sanitizeKoreanChunk(koreanChunk(chunks[2])) || "논지의 확장과 근거 제시";
    var chunk3Ko = sanitizeKoreanChunk(koreanChunk(chunks[3])) || "결론 및 요약 귀결";
    var topicOptions = [
      "Only minor historical anecdotes explain how " + keyTerm + " first emerged.",
      "The passage emphasizes how " + keyTerm + " creates meaningful impact through " + secondTerm + " and broader strategic value.",
      "Financial constraints make it impossible to sustain any form of " + keyTerm + ".",
      "Strict government regulation should eliminate " + secondTerm + " from modern industries.",
      "Individual preferences rarely change regardless of how " + keyTerm + " is designed."
    ];
    return normalizeTransformPayload({
      demo: demo,
      transcript: transcript,
      gradeLevel: gradeProfile.code,
      gradeLabel: gradeProfile.badge,
      blank: {
        questionType: "blank",
        instruction: "[" + gradeProfile.shortLabel + " 빈칸 추론] 다음 빈칸에 들어갈 말로 가장 적절한 것을 고르시오.",
        passage: blankPassage,
        options: blankOptions,
        answer: 3,
        clue: "원문 인용 근거: \"" + firstSent + "\"",
        explanation: {
          passageClues: [
            {
              quote: firstSent,
              translation: firstSentKo,
              analysis: "지문의 도입부에서 핵심 소재('" + keyTerm + "')가 수행하는 중심 기능과 방향성을 제시하는 직접 단서입니다."
            },
            {
              quote: secondSent,
              translation: sanitizeKoreanChunk(koreanChunk(secondSent)) || "본문의 핵심 근거를 구체화하는 진술",
              analysis: "핵심 개념('" + secondTerm + "')과 연결되어 빈칸이 요구하는 결론부의 의미 범위를 좁혀 줍니다."
            }
          ],
          stepByStepReasoning: [
            "1단계: 도입 단서 \"" + firstSent + "\"에서 글쓴이가 '" + keyTerm + "(" + keyTermKo + ")'의 긍정적·기능적 역할을 중심으로 논지를 전개함을 확인합니다.",
            "2단계: 이어지는 진술 \"" + secondSent + "\"와의 논리적 호응을 고려하면, 빈칸 구간에는 원문의 핵심 귀결인 '" + targetPhrase + "(" + targetPhraseKo + ")'가 들어가야 문장의 의미가 완결됩니다."
          ],
          distractorAnalysis: [
            {
              choiceNumber: 1,
              choiceTranslation: keyTermKo + "이(가) 사회에 미치는 광범위한 영향을 무시하는 것",
              isCorrect: false,
              verdictTag: "논리 역전",
              reason: "본문은 '" + keyTerm + "'의 영향력과 역할을 강조하므로, 이를 무시한다는 진술은 원문과 정반대입니다."
            },
            {
              choiceNumber: 2,
              choiceTranslation: secondTermKo + " 구상에 대한 장기 투자를 제한하는 것",
              isCorrect: false,
              verdictTag: "본문 미언급",
              reason: "본문에는 '" + secondTerm + "'에 대한 투자를 제한하거나 축소해야 한다는 내용이 언급되지 않았습니다."
            },
            {
              choiceNumber: 3,
              choiceTranslation: targetPhraseKo,
              isCorrect: true,
              verdictTag: "정답",
              reason: "인용된 본문 단서의 논리 전개와 원문 결론부의 구문 구조에 정확히 일치하는 핵심 표현입니다."
            },
            {
              choiceNumber: 4,
              choiceTranslation: "핵심 " + keyTermKo + " 원칙을 단기 유행으로 대체하는 것",
              isCorrect: false,
              verdictTag: "내용 왜곡",
              reason: "본문은 단기 유행으로의 대체를 주장하지 않으며 '" + keyTerm + "'의 본질적 기능에 초점을 맞춥니다."
            },
            {
              choiceNumber: 5,
              choiceTranslation: keyTermKo + "의 결과를 정책적 고려와 분리하는 것",
              isCorrect: false,
              verdictTag: "범위 이탈",
              reason: "본문의 전개는 요소들 간의 연계와 의미를 설명하므로, 이를 인위적으로 분리한다는 진술은 어긋납니다."
            }
          ]
        }
      },
      ordering: {
        questionType: "ordering",
        instruction: "[" + gradeProfile.shortLabel + " 순서 배열] 주어진 글 다음에 이어질 글의 순서로 가장 적절한 것을 고르시오.",
        intro: chunks[0],
        sentences: [
          { label: "A", text: chunks[2] },
          { label: "B", text: chunks[1] },
          { label: "C", text: chunks[3] }
        ],
        options: ["(A)-(C)-(B)", "(B)-(A)-(C)", "(B)-(C)-(A)", "(C)-(A)-(B)", "(C)-(B)-(A)"],
        answer: 2,
        clue: "도입부 \"" + chunks[0] + "\" → (B) \"" + chunks[1] + "\" 연결 고리",
        explanation: {
          passageClues: [
            {
              quote: chunks[0],
              translation: chunk0Ko,
              analysis: "주어진 도입 글로, 뒤이어 구체화될 핵심 대상과 화제를 최초로 도입합니다."
            },
            {
              quote: chunks[1],
              translation: chunk1Ko,
              analysis: "도입 글 바로 뒤에 이어져 화제를 직접 받아 세부 논지를 전개하는 (B) 단락의 핵심 연결 고리입니다."
            }
          ],
          stepByStepReasoning: [
            "1단계: 주어진 도입 글 \"" + chunks[0] + "\"의 핵심 화제를 가장 먼저 구체적으로 이어받는 단락은 (B)(\"" + chunks[1] + "\")입니다.",
            "2단계: (B)에서 제시된 근거를 바탕으로 (A)(\"" + chunks[2] + "\")가 논의를 확장한 뒤, 마지막으로 (C)(\"" + chunks[3] + "\")가 결론을 마무리하므로 ② (B)-(A)-(C)가 올바른 순서입니다."
          ],
          distractorAnalysis: [
            {
              choiceNumber: 1,
              choiceTranslation: "(A)-(C)-(B) 순서 배열",
              isCorrect: false,
              verdictTag: "연결 고리 단절",
              reason: "도입부 직후 (B)의 선행 설명 없이 (A)가 먼저 나오면 논리적 맥락이 건너뛰어 부자연스럽습니다."
            },
            {
              choiceNumber: 2,
              choiceTranslation: "(B)-(A)-(C) 순서 배열",
              isCorrect: true,
              verdictTag: "정답",
              reason: "도입 글 → (B) 핵심 부연 → (A) 논리 확장 → (C) 결론 귀결로 원문의 응집성 고리가 정확히 이어집니다."
            },
            {
              choiceNumber: 3,
              choiceTranslation: "(B)-(C)-(A) 순서 배열",
              isCorrect: false,
              verdictTag: "결론 선행 오류",
              reason: "(C)는 (A)의 논의를 종합해 마무리하는 위치이므로 (A)보다 앞에 오면 흐름이 깨집니다."
            },
            {
              choiceNumber: 4,
              choiceTranslation: "(C)-(A)-(B) 순서 배열",
              isCorrect: false,
              verdictTag: "도입 연결 불일치",
              reason: "결론 성격의 (C)가 도입 글 바로 뒤에 위치하여 글의 전개 방향이 역전됩니다."
            },
            {
              choiceNumber: 5,
              choiceTranslation: "(C)-(B)-(A) 순서 배열",
              isCorrect: false,
              verdictTag: "인과 단절",
              reason: "(C)가 먼저 제시되고 근거인 (B)와 (A)가 뒤에 배치되어 원문의 인과 순서를 위배합니다."
            }
          ]
        }
      },
      topic_sentence: {
        questionType: "topic_sentence",
        instruction: "[" + gradeProfile.shortLabel + " 주제문 찾기] 다음 글의 핵심 주장을 가장 잘 나타내는 주제문(Topic Sentence)으로 가장 적절한 것을 고르시오.",
        passage: source.text,
        logicStructure: "핵심 화제 제시(\"" + firstSent.slice(0, 42) + "...\") → 근거 확장 → 핵심 결론 도출",
        options: topicOptions,
        answer: 2,
        clue: "원문 핵심 문장: \"" + firstSent + "\"",
        explanation: {
          passageClues: [
            {
              quote: firstSent,
              translation: firstSentKo,
              analysis: "글의 중심 화제인 '" + keyTerm + "'와 핵심 관점을 명확히 설정하는 주제 근거 문장입니다."
            },
            {
              quote: targetSentence,
              translation: sanitizeKoreanChunk(koreanChunk(targetSentence)) || "지문의 최종 결론을 요약하는 문장",
              analysis: "글 전체의 논의를 마무리하며 필자의 최종 요지를 집약해 보여 줍니다."
            }
          ],
          stepByStepReasoning: [
            "1단계: 첫 문장 \"" + firstSent + "\"에서 핵심 소재 '" + keyTerm + "(" + keyTermKo + ")'의 중심 역할을 제시합니다.",
            "2단계: 결론 문장 \"" + targetSentence + "\"까지 관통하는 핵심 축은 '" + keyTerm + "'와 '" + secondTerm + "'가 만들어 내는 전략적·의미적 효과이므로, 이를 빠짐없이 포괄하는 ②번이 주제문입니다."
          ],
          distractorAnalysis: [
            {
              choiceNumber: 1,
              choiceTranslation: "사소한 역사적 일화만이 " + keyTermKo + "의 기원을 설명한다.",
              isCorrect: false,
              verdictTag: "지엽적 세부",
              reason: "본문은 역사적 일화가 아니라 '" + keyTerm + "'의 기능과 의미를 다루고 있어 초점이 어긋납니다."
            },
            {
              choiceNumber: 2,
              choiceTranslation: "이 글은 " + keyTermKo + "이(가) " + secondTermKo + " 및 폭넓은 전략적 가치를 통해 의미 있는 영향을 창출하는 방식을 강조한다.",
              isCorrect: true,
              verdictTag: "정답",
              reason: "본문 도입부(\"" + firstSent + "\")와 결론부의 핵심 주장 두 축을 빠짐없이 포괄하는 주제문입니다."
            },
            {
              choiceNumber: 3,
              choiceTranslation: "재정적 제약 때문에 어떤 형태의 " + keyTermKo + "도 지속할 수 없다.",
              isCorrect: false,
              verdictTag: "내용 왜곡",
              reason: "본문은 '" + keyTerm + "'의 지속 불가능성이나 재정 파탄을 주장하지 않습니다."
            },
            {
              choiceNumber: 4,
              choiceTranslation: "엄격한 정부 규제가 현대 산업에서 " + secondTermKo + "을(를) 제거해야 한다.",
              isCorrect: false,
              verdictTag: "본문 미언급",
              reason: "정부 규제를 통한 제거 주장은 본문에 전혀 등장하지 않는 외부 내용입니다."
            },
            {
              choiceNumber: 5,
              choiceTranslation: keyTermKo + "의 설계 방식과 무관하게 개인의 선호는 거의 변하지 않는다.",
              isCorrect: false,
              verdictTag: "인과 역전",
              reason: "본문이 설명하는 '" + keyTerm + "'의 영향력과 작용 가능성을 부정하는 상반된 진술입니다."
            }
          ]
        }
      }
    }, source.text);
  }
  return {
    demo: demo,
    engine: "local",
    transcript: transcript,
    sentences: segmentSentences(source.text).map(localSentenceRow)
  };
}

function showParsed(task, data, meta) {
  console.log("API Response:", data);
  if (data && typeof data.error === "string" && data.error.trim() && !data.demo) {
    setHeading(task);
    renderError(data.error.trim(), transcriptHtml(data));
    els.resultTitle.focus();
    return;
  }
  var banner = data && data.engine === "local"
    ? '<p class="note">이 브라우저가 문장 경계와 전치사 경계로 지문을 나누어 직독직해를 만들었습니다.</p>'
    : data && data.demo
      ? '<p class="note">시뮬레이션 모드입니다. 입력한 지문(사진만 있으면 예시 지문)으로 이 브라우저가 해석, 요약, 해설, 변형 문제를 만들었습니다. API가 연결되면 같은 칸이 모델 결과로 바뀝니다.</p>'
      : "";
  els.resultBody.dataset.state = "ready";
  els.resultBody.classList.remove("is-revealed");
  els.resultBody.innerHTML = banner + transcriptHtml(data) + RENDERERS[task](data);
  void els.resultBody.offsetWidth;
  els.resultBody.classList.add("is-revealed");
  els.resultMeta.textContent = meta;
  showResultActions(true);
  els.resultTitle.focus();
  if (window.matchMedia("(max-width: 1023px)").matches) {
    els.resultTitle.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

function expandSlashed(list) {
  var out = [];
  asArray(list).forEach(function (part) {
    String(part || "").replace(/\/\/+/g, " ").split(/\s+\/\s+/).forEach(function (bit) {
      var clean = bit.replace(/\s+/g, " ").trim();
      if (clean) out.push(clean);
    });
  });
  return out;
}

function passageWords(text) {
  var found = String(text || "").match(/[A-Za-z0-9]+(?:['’][A-Za-z]+)?/g) || [];
  return found.map(function (word) { return word.toLowerCase(); });
}

function pairedChunks(original, chunks, literals) {
  if (!chunks.length || chunks.length !== literals.length) return false;
  if (!literals.every(function (part) { return /[가-힣]/.test(part); })) return false;
  var source = passageWords(original);
  var covered = passageWords(chunks.join(" "));
  if (source.length !== covered.length) return false;
  for (var i = 0; i < source.length; i += 1) {
    if (source[i] !== covered[i]) return false;
  }
  return true;
}

function localSentenceRow(sentence) {
  var chunks = chunkParts(sentence);
  return {
    original: sentence,
    chunks: chunks,
    literal_chunks: sentenceMappedChunks(sentence, chunks)
  };
}

function translateCoverageOk(sentences, rawPassage) {
  var src = String(rawPassage || "").replace(/\s*\/\/+\s*/g, " ").replace(/\s+\/\s+/g, " ").trim();
  if (!src || src.indexOf("(텍스트 없음") === 0) return true;
  var srcWords = (src.toLowerCase().replace(/’/g, "'").match(/[a-z0-9]+(?:'[a-z0-9]+)?/g) || []);
  if (srcWords.length < 6) return true;
  var outText = asArray(sentences).map(function (row) {
    return asArray(row && row.engChunks).join(" ");
  }).join(" ");
  var outWords = (outText.toLowerCase().replace(/’/g, "'").match(/[a-z0-9]+(?:'[a-z0-9]+)?/g) || []);
  if (outWords.length < Math.floor(srcWords.length * 0.85)) return false;
  var outSet = {};
  outWords.forEach(function (w) { outSet[w] = true; });
  var srcParens = src.match(/\(([^)]+)\)/g) || [];
  for (var i = 0; i < srcParens.length; i += 1) {
    var pWords = (srcParens[i].slice(1, -1).toLowerCase().match(/[a-z0-9]+/g) || []);
    if (pWords.length >= 2 && !pWords.every(function (w) { return outSet[w]; })) return false;
  }
  return true;
}

function normalizeTranslatePayload(data, rawPassage) {
  var source = asArray(data && data.sentences);
  if (!source.length && data && (data.engChunks || data.korChunks)) source = [data];
  var expectedSentences = rawPassage ? segmentSentences(rawPassage) : [];
  var sentences = source.map(function (item, idx) {
    if (!item || typeof item !== "object") return null;
    var rawEngList = asArray(item.engChunks);
    if (!rawEngList.length) rawEngList = asArray(item.chunks);
    var hasEmptyEng = rawEngList.some(function (part) { return !chunkKey(part); });
    var modelEng = rawEngList.map(chunkKey).filter(Boolean);
    var original = String(item.original || expectedSentences[idx] || "").replace(/\s*\/\/+\s*/g, " ").replace(/\s+\/\s+/g, " ").replace(/\s+/g, " ").trim();
    var canonicalEng = expectedSentences[idx] ? chunkParts(expectedSentences[idx]) : (original ? chunkParts(original) : []);
    var engChunks = modelEng.length ? modelEng : canonicalEng;
    if (!engChunks.length) return null;
    var rawKorList = asArray(item.korChunks);
    if (!rawKorList.length) rawKorList = asArray(item.literal_chunks);
    var hasEmptyKor = rawKorList.some(function (part) { return !String(part == null ? "" : part).trim(); });
    var rawLengthMatch = !hasEmptyEng && !hasEmptyKor && rawKorList.length === engChunks.length;
    var rawValid = rawLengthMatch && rawKorList.every(function (kPart, kIdx) {
      return isValidKoreanChunk(postprocessKorChunk(engChunks[kIdx] || "", kPart), engChunks[kIdx] || "");
    });
    var fullKor = String(item.fullKor || item.full_kor || item.translation || "").trim();
    var korChunks = alignKorToEng(engChunks, rawKorList, fullKor, original);
    if (!original) original = engChunks.join(" ");
    return {
      original: original,
      fullKor: fullKor,
      engChunks: engChunks,
      korChunks: korChunks,
      chunks: engChunks,
      literal_chunks: korChunks,
      rawValid: rawValid
    };
  }).filter(Boolean);
  return {
    transcript: String(data && data.transcript || ""),
    sentences: sentences,
    coverageOk: translateCoverageOk(sentences, rawPassage),
    demo: false
  };
}

function sentenceIsReady(item) {
  if (!item || typeof item !== "object") return false;
  var eng = asArray(item.engChunks);
  var kor = asArray(item.korChunks);
  if (!eng.length || eng.length !== kor.length) return false;
  if (item.rawValid === false) return false;
  return eng.every(function (part, index) {
    var eClean = String(part || "").trim();
    var kClean = String(kor[index] || "").trim();
    return Boolean(eClean) && Boolean(kClean) && isValidKoreanChunk(kClean, eClean);
  });
}

function translationIsReady(data) {
  var sentences = asArray(data && data.sentences);
  if (!sentences.length) return false;
  if (data && data.coverageOk === false) return false;
  return sentences.every(sentenceIsReady);
}

async function retryIncompleteSentences(data, settings, system, info, temperature, signal, schema) {
  var sentences = asArray(data && data.sentences);
  if (!sentences.length) return data;
  for (var i = 0; i < sentences.length; i += 1) {
    if (signal && signal.aborted) break;
    var row = sentences[i];
    if (sentenceIsReady(row)) continue;
    var targetSentence = String(row && row.original || asArray(row && row.engChunks).join(" ") || "").trim();
    if (!targetSentence) continue;
    console.warn("누락/불량 의심 문장 개별 재요청 (Sentence Retry):", i + 1, targetSentence);
    var singlePrompt = buildUserPrompt(info.instruction, targetSentence, false, "translate");
    try {
      var retryRes;
      if (settings.fromEnv) {
        retryRes = await askGeminiFromEnv(system, singlePrompt, null, temperature, signal, schema, {
          task: "translate",
          passage: targetSentence
        });
      } else if (settings.provider === "gemini") {
        retryRes = await askGemini(settings, system, singlePrompt, null, temperature, signal, schema);
      } else {
        retryRes = await askModel(settings, system, singlePrompt, null, temperature, signal);
      }
      var retryParsed = normalizeTranslatePayload(parseModelJson(retryRes.text), targetSentence);
      var replacement = asArray(retryParsed && retryParsed.sentences)[0];
      if (replacement) {
        sentences[i] = replacement;
      }
    } catch (retryErr) {
      if (retryErr && retryErr.name === "AbortError") throw retryErr;
      console.warn("문장 개별 재요청 실패, 로컬 방어 번역 유지:", retryErr);
    }
  }
  return data;
}

function waitForTurn(ms, signal) {
  return new Promise(function (resolve, reject) {
    var timer = window.setTimeout(function () {
      if (signal) signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    function onAbort() {
      window.clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    }
    if (!signal) return;
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort);
  });
}

async function runTask(task) {
  var info = TASKS[task];
  if (!info) return;
  invalidatePendingWork();
  var token = renderToken;
  var controller = new AbortController();
  abortController = controller;
  requestKind = "task";
  selectedTask = task;
  markSelected();
  var timedOut = false;
  var timer = window.setTimeout(function () {
    timedOut = true;
    controller.abort();
  }, 120000);
  setBusy(task, true);
  renderLoading(task);
  try {
    await uploadGate;
    if (ocrListen) await ocrQueue;
    if (token !== renderToken || controller.signal.aborted) return;
    var passage = analysisPassage(els.passage.value);
    var useText = passage.length >= 40;
    if (!useText && !imageFile) {
      setHeading(task);
      renderError(passage
        ? "지문이 너무 짧습니다. 해석할 문장이 있는 한 문단을 넣어 주세요."
        : "영어 지문을 붙여 넣거나, 지문이 보이는 사진을 올려 주세요.");
      return;
    }
    var settings = await resolveGeminiSettings(task);
    if (token !== renderToken || controller.signal.aborted) return;
    if (!settings) {
      var localMock = await buildMockAsync(task, passage, Boolean(imageFile));
      if (token !== renderToken || controller.signal.aborted) return;
      showParsed(task, localMock, task === "translate" ? "브라우저 직독직해" : "시뮬레이션 · 저장된 API 키 없음");
      return;
    }
    var schema = task === "translate" ? TRANSLATE_SCHEMA : task === "transform" ? TRANSFORM_SCHEMA : null;
    var prompt = buildUserPrompt(info.instruction, useText ? passage : "", !useText && Boolean(imageFile), task, selectedGradeLevel);
    if (task === "translate" && useText) {
      console.log("API 전송 문장", segmentSentences(passage).map(slashSentence));
    }
    var system = task === "translate"
      ? TRANSLATE_SYSTEM_PROMPT
      : task === "summary"
        ? SUMMARY_SYSTEM_PROMPT
        : task === "transform"
          ? buildTransformSystemPrompt(selectedGradeLevel)
          : SYSTEM_PROMPT;
    var image = useText ? null : imageFile;
    var temperature = task === "transform" ? 0.55 : 0.2;
    var attempts = settings.fromEnv ? 2 : 3;
    var result = null;
    var parsed = null;
    var lastCandidate = null;
    for (var attempt = 0; attempt < attempts; attempt += 1) {
      if (token !== renderToken || controller.signal.aborted) return;
      if (settings.fromEnv) {
        result = await askGeminiFromEnv(system, prompt, image, temperature, controller.signal, schema, {
          task: task,
          gradeLevel: selectedGradeLevel,
          passage: useText ? passage : ""
        });
      } else if (settings.provider === "gemini") {
        result = await askGemini(settings, system, prompt, image, temperature, controller.signal, schema);
      } else {
        result = await askModel(settings, system, prompt, image, temperature, controller.signal);
      }
      if (token !== renderToken || controller.signal.aborted) return;
      try {
        parsed = parseModelJson(result.text);
      } catch (error) {
        parsed = null;
      }
      console.log("API Response:", parsed);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        if (task === "summary") parsed = normalizeSummaryPayload(parsed);
        if (task === "translate") {
          parsed = normalizeTranslatePayload(parsed, useText ? passage : "");
          if (parsed && asArray(parsed.sentences).length && !translationIsReady(parsed)) {
            parsed = await retryIncompleteSentences(parsed, settings, system, info, temperature, controller.signal, schema);
          }
          if (parsed && asArray(parsed.sentences).length) lastCandidate = parsed;
        }
        if (task === "transform") {
          parsed = normalizeTransformPayload(parsed, useText ? passage : "");
          if (parsed && asArray(parsed.questions).length) lastCandidate = parsed;
        }
        var taskOk = task === "translate"
          ? translationIsReady(parsed)
          : task === "transform"
            ? transformIsReady(parsed, useText ? passage : "")
            : true;
        if (taskOk) break;
      }
      parsed = null;
      if (attempt < attempts - 1) await waitForTurn(400 * Math.pow(2, attempt), controller.signal);
    }
    if (token !== renderToken || controller.signal.aborted) return;
    if (!parsed && (task === "translate" || task === "transform") && lastCandidate) {
      parsed = lastCandidate;
    }
    if (!parsed) {
      if (task === "translate") {
        showParsed(task, await buildMockAsync(task, passage, Boolean(imageFile)), "방어 모드 · 직독직해 자동 보정");
        return;
      }
      showParsed(task, await buildMockAsync(task, passage, Boolean(imageFile)), "시뮬레이션 · 모델 응답을 읽지 못해 예시로 표시");
      return;
    }
    var gradeBadgeNote = task === "transform" && GRADE_LEVELS[selectedGradeLevel]
      ? " · " + GRADE_LEVELS[selectedGradeLevel].badge
      : "";
    var tokenNote = result.tokens ? " · " + Number(result.tokens).toLocaleString("ko-KR") + " tokens" : "";
    var metaName = settings.fromEnv ? "Gemini " + settings.model : settings.model;
    showParsed(task, parsed, metaName + gradeBadgeNote + tokenNote);
  } catch (error) {
    if (token !== renderToken) return;
    setHeading(task);
    if (error.name === "AbortError" && !timedOut) {
      renderError("분석을 취소했습니다.");
    } else if (task === "translate") {
      renderError(error.message || "번역 응답이 완전하지 않습니다. 다시 제출해 주세요.");
    } else if (canSimulate(error)) {
      var passageNow = analysisPassage(els.passage.value);
      showParsed(task, await buildMockAsync(task, passageNow, Boolean(imageFile)), "시뮬레이션 · " + simulationReason(error, timedOut));
    } else {
      renderError(error.message || "분석을 끝내지 못했습니다.");
    }
  } finally {
    window.clearTimeout(timer);
    if (abortController === controller) {
      abortController = null;
      requestKind = null;
    }
    if (token === renderToken || abortController === null) setBusy(task, false);
  }
}

async function testConnection() {
  els.formError.textContent = "";
  els.testStatus.textContent = "";
  if (abortController) {
    els.formError.textContent = "다른 요청이 끝난 뒤 연결을 시험해 주세요.";
    return;
  }
  var settings;
  try {
    settings = collectSettings();
  } catch (error) {
    els.formError.textContent = error.message;
    return;
  }
  persistSettings(settings);
  abortController = new AbortController();
  requestKind = "test";
  els.testConnection.disabled = true;
  els.testConnection.textContent = "확인 중…";
  try {
    var result = await askModel(
      settings,
      '연결 테스트입니다. 다른 말 없이 {"ok":true,"service":"folio"} JSON만 답하세요.',
      "ping",
      null,
      0,
      abortController.signal
    );
    parseModelJson(result.text);
    els.testStatus.textContent = "연결되었습니다. " + settings.model + " 모델이 응답했습니다.";
  } catch (error) {
    if (error.name === "AbortError") {
      els.formError.textContent = "연결 테스트를 취소했습니다.";
    } else {
      els.formError.textContent = error.message || "연결에 실패했습니다.";
    }
  } finally {
    abortController = null;
    requestKind = null;
    els.testConnection.disabled = false;
    els.testConnection.textContent = "연결 테스트";
  }
}

function bind() {
  els.passage.addEventListener("input", scheduleSourceNote);
  els.loadSample.addEventListener("click", function () {
    if (els.passage.value.trim() && !window.confirm("지금 입력한 지문을 예시 지문으로 바꿀까요?")) return;
    els.passage.value = SAMPLE_PASSAGE;
    clearImage();
    updateSourceNote();
    els.passage.focus();
  });
  els.clearPassage.addEventListener("click", function () {
    els.passage.value = "";
    updateSourceNote();
  });
  els.file.addEventListener("change", function () {
    acceptImage(els.file.files && els.file.files[0]);
  });
  els.camera.addEventListener("change", function () {
    acceptImage(els.camera.files && els.camera.files[0]).then(function () {
      if (imageFile) setSourceMode("file");
    });
  });
  els.showFile.addEventListener("click", function () { setSourceMode("file"); });
  els.showLive.addEventListener("click", function () { setSourceMode("live"); });
  els.startCamera.addEventListener("click", startCamera);
  els.stopCamera.addEventListener("click", stopCamera);
  els.flipCamera.addEventListener("click", function () {
    facingMode = facingMode === "environment" ? "user" : "environment";
    startCamera();
  });
  els.capturePhoto.addEventListener("click", capturePhoto);
  window.addEventListener("pagehide", stopCamera);
  els.dropzone.addEventListener("click", function (event) {
    if (event.target.closest("button, label, input, a")) return;
    els.file.click();
  });
  ["dragenter", "dragover"].forEach(function (name) {
    els.dropzone.addEventListener(name, function (event) {
      event.preventDefault();
      els.dropzone.dataset.hot = "true";
    });
  });
  ["dragleave", "drop"].forEach(function (name) {
    els.dropzone.addEventListener(name, function (event) {
      event.preventDefault();
      els.dropzone.dataset.hot = "false";
    });
  });
  els.dropzone.addEventListener("drop", function (event) {
    acceptImage(event.dataTransfer.files && event.dataTransfer.files[0]);
  });
  els.removeImage.addEventListener("click", clearImage);
  els.taskGrid.addEventListener("click", function (event) {
    var button = event.target.closest("[data-task]");
    if (!button || button.disabled) return;
    selectedTask = button.dataset.task;
    markSelected();
  });
  if (els.gradeSelector) {
    els.gradeSelector.addEventListener("click", function (event) {
      var button = event.target.closest("[data-grade]");
      if (!button || button.disabled) return;
      var code = button.dataset.grade;
      if (!GRADE_LEVELS[code]) return;
      selectedGradeLevel = code;
      syncGradeLevelUI();
      if (selectedTask === "transform" && els.resultBody && els.resultBody.dataset.state === "ready") {
        setHeading("transform");
      }
    });
  }
  els.submit.addEventListener("click", function () {
    if (!isSubmitted) {
      revealWorkspace();
      return;
    }
    runTask(selectedTask);
  });
  els.resultBody.addEventListener("click", function (event) {
    var button = event.target.closest("[data-reveal]");
    if (!button) return;
    var card = button.closest("[data-question]");
    var panel = card.querySelector("[data-answer]");
    var opening = panel.classList.contains("hidden");
    panel.classList.toggle("hidden");
    button.textContent = opening ? "정답 숨기기" : "정답과 해설 보기";
    card.querySelectorAll("[data-option]").forEach(function (option) {
      var marked = opening && option.dataset.option === panel.dataset.answer;
      option.classList.toggle("is-correct", marked);
    });
  });
  els.copyResult.addEventListener("click", async function () {
    var text = els.resultBody.innerText.trim();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
    } catch (error) {
      var area = document.createElement("textarea");
      area.value = text;
      document.body.appendChild(area);
      area.select();
      document.execCommand("copy");
      area.remove();
    }
    els.copyResult.textContent = "복사됨";
    window.setTimeout(function () { els.copyResult.textContent = "결과 복사"; }, 1400);
  });
  els.clearResult.addEventListener("click", renderEmpty);
  els.closeSettings.addEventListener("click", function () { els.dialog.close(); });
  els.dialog.addEventListener("click", function (event) {
    if (event.target === els.dialog) els.dialog.close();
  });
  els.dialog.addEventListener("close", function () {
    if (requestKind === "test" && abortController) abortController.abort();
  });
  els.form.addEventListener("submit", function (event) {
    event.preventDefault();
    els.formError.textContent = "";
    try {
      persistSettings(collectSettings());
      els.dialog.close();
    } catch (error) {
      els.formError.textContent = error.message;
    }
  });
  document.querySelectorAll('input[name="provider"]').forEach(function (input) {
    input.addEventListener("change", function () {
      if (!input.checked) return;
      applyProviderUI(input.value, defaultModel(input.value));
    });
  });
  els.modelPreset.addEventListener("change", function () {
    els.customModelWrap.classList.toggle("hidden", els.modelPreset.value !== "custom");
    if (els.modelPreset.value === "custom") els.customModel.focus();
  });
  els.toggleKey.addEventListener("click", function () {
    var showing = els.apiKey.type === "text";
    els.apiKey.type = showing ? "password" : "text";
    els.toggleKey.textContent = showing ? "보기" : "숨기기";
  });
  els.testConnection.addEventListener("click", testConnection);
  els.clearKey.addEventListener("click", function () {
    localStorage.removeItem(STORAGE_KEY);
    sessionStorage.removeItem(STORAGE_KEY);
    els.apiKey.value = "";
    updateKeyChip(null);
    els.testStatus.textContent = "";
    els.formError.textContent = "이 브라우저에 저장된 키를 지웠습니다.";
  });
  els.showLogin.addEventListener("click", function () { setAuthMode("login"); });
  els.showSignup.addEventListener("click", function () { setAuthMode("signup"); });
  els.authForm.addEventListener("submit", submitAuth);
  els.logout.addEventListener("click", logout);
  els.adminMark.addEventListener("click", noteAdminClick);
  document.addEventListener("keydown", function (event) {
    if (event.repeat) return;
    if (event.key.toLowerCase() !== "k" || !event.shiftKey || !(event.ctrlKey || event.metaKey)) return;
    event.preventDefault();
    if (els.dialog.open) els.dialog.close();
    else openSettings();
  });
}

function readUsers() {
  try {
    var parsed = JSON.parse(localStorage.getItem(USERS_KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    return [];
  }
}

function writeUsers(users) {
  localStorage.setItem(USERS_KEY, JSON.stringify(users));
}

function readSession() {
  try {
    var parsed = JSON.parse(sessionStorage.getItem(SESSION_KEY) || "null");
    if (!parsed || !parsed.email) return null;
    return parsed;
  } catch (error) {
    return null;
  }
}

function validEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || "").trim());
}

function setAuthMessage(text, kind) {
  els.authMessage.textContent = text || "";
  els.authMessage.classList.toggle("is-error", kind === "error");
  els.authMessage.classList.toggle("is-ok", kind !== "error" && Boolean(text));
}

function setAuthMode(mode) {
  authMode = mode === "signup" ? "signup" : "login";
  var signup = authMode === "signup";
  els.showLogin.dataset.active = signup ? "false" : "true";
  els.showSignup.dataset.active = signup ? "true" : "false";
  els.showLogin.setAttribute("aria-selected", signup ? "false" : "true");
  els.showSignup.setAttribute("aria-selected", signup ? "true" : "false");
  els.authSubmit.textContent = signup ? "회원가입" : "로그인";
  els.authLead.textContent = signup
    ? "이 브라우저에만 남는 시연용 계정을 만듭니다."
    : "영어 지문 분석실에 들어가려면 로그인하세요.";
  els.authPassword.autocomplete = signup ? "new-password" : "current-password";
  setAuthMessage("");
}

function showView(loggedIn) {
  els.authScreen.classList.toggle("hidden", loggedIn);
  els.appScreen.classList.toggle("hidden", !loggedIn);
  if (!loggedIn) return;
  var session = readSession();
  els.sessionEmail.textContent = session ? session.email : "";
  warmOcrWorker();
}

function submitAuth(event) {
  event.preventDefault();
  var email = els.authEmail.value.trim().toLowerCase();
  var password = els.authPassword.value;
  if (!validEmail(email)) {
    setAuthMessage("이메일 형식을 확인해 주세요.", "error");
    return;
  }
  if (password.length < 6) {
    setAuthMessage("비밀번호는 6자 이상으로 입력해 주세요.", "error");
    return;
  }
  var users = readUsers();
  var found = null;
  users.forEach(function (user) {
    if (user.email === email) found = user;
  });
  if (authMode === "signup") {
    if (found) {
      setAuthMessage("이미 가입된 이메일입니다. 로그인해 주세요.", "error");
      return;
    }
    users.push({ email: email, password: password });
    writeUsers(users);
    els.authPassword.value = "";
    setAuthMode("login");
    setAuthMessage("가입되었습니다. 같은 이메일로 로그인해 주세요.", "ok");
    return;
  }
  if (!found || found.password !== password) {
    setAuthMessage("이메일 또는 비밀번호가 맞지 않습니다.", "error");
    return;
  }
  sessionStorage.setItem(SESSION_KEY, JSON.stringify({ email: email }));
  els.authPassword.value = "";
  setAuthMessage("");
  showView(true);
}

function logout() {
  stopCamera();
  sessionStorage.removeItem(SESSION_KEY);
  resetWorkspace();
  renderEmpty();
  showView(false);
  setAuthMode("login");
  els.authPassword.value = "";
}

function noteAdminClick() {
  var now = Date.now();
  adminClicks = adminClicks.filter(function (time) { return now - time < 4000; });
  adminClicks.push(now);
  if (adminClicks.length < 5) return;
  adminClicks = [];
  openSettings();
}

bind();
refreshEnvGemini().then(function () {
  updateKeyChip(loadSettings());
});
fillSettingsForm();
updateSourceNote();
renderEmpty();
resetWorkspace();
setAuthMode("login");
showView(Boolean(readSession()));
