#!/usr/bin/env python3
"""Folio 로컬 서버. .env의 GEMINI_API_KEY로 Gemini를 호출하고 정적 파일을 제공합니다."""

import argparse
import json
import os
import re
import ssl
import threading
import time
import traceback
import urllib.error
import urllib.parse
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
ENV_PATH = ROOT / ".env"
DEFAULT_MODEL = "gemini-3.8-flash"
MODEL_RE = re.compile(r"^gemini-[A-Za-z0-9._-]{1,80}$")
MODEL_ALIASES = {
    "gemini-1.5-flash": "gemini-3.8-flash",
    "gemini-2.0-flash": "gemini-3.8-flash",
    "gemini-2.5-flash": "gemini-3.8-flash",
}
FALLBACK_MODELS = ("gemini-3.8-flash", "gemini-3.5-flash")
HEALTHCHECK_SAMPLE_SENTENCE = (
    "The economic benefit of culturtainment makes it attractive to politicians and policy makers alike."
)
HEALTHCHECK_SAMPLE_CHUNKS = [
    "The economic benefit",
    "of culturtainment",
    "makes it attractive",
    "to politicians",
    "and policy makers alike.",
]
MAX_BODY = 12 * 1024 * 1024
SYSTEM_INSTRUCTION = """당신은 영어 지문의 문맥과 통사 구조를 정밀하게 분석하여, 골드 스탠다드 수준의 직독직해(Chunk-based Direct Reading)를 생성하는 학술·시사 전문 번역 엔진입니다.
단어 단위 기계 직역(word-by-word)과 임의 생략(omission)을 절대 금지하며, 문장 전체의 맥락을 반영한 자연스러운 직독직해 표현을 임의의 모든 영어 지문에 일관되게 적용하십시오.

[1단계: 문장 종결(`//`) 및 의미 단위(`/`) 청크 분할 기준 (Chunk & Delimiter Granularity)]
- 문장 끝 경계는 `//`로, 문장 내부의 의미 단위(주어부, 서술부/동사구, 목적어/보어, 전치사구, to부정사구, 분사구문, 관계절, 병렬·도치·생략 구문, 괄호 내 나열 요소)는 공백 포함 슬래시(` / `)로 구분된 구조를 따릅니다.
- 단, 반환하는 JSON 배열(`engChunks`, `korChunks`)의 각 원소 문자열 안에는 구분자 `/`나 `//`를 넣지 말고 순수 텍스트 청크만 담으십시오(구분자는 UI가 배열 경계와 문장 끝에 렌더링합니다).
- 입력에 문장별 고정 영어 청크 배열(`engChunks`)이 제공된 경우, 그 개수와 순서를 단 하나도 변경·병합·누락하지 말고 그대로 유지하십시오. 이미지 입력 등 분할 없이 원문만 주어진 경우에도 아래 골드 스탠다드와 동일한 입자 크기(Granularity)로 직접 `engChunks`를 분할하십시오:
  1) 도치·생략 구문: `and with them` / `new culturtainment experiences`처럼 전치사구와 도치된 명사구를 분리하여 호흡을 살립니다.
  2) 목적 to부정사구 + 복합 수식어구: `in order to develop` / `celebrations and commemorations` / `into larger and more high-profile events`처럼 동사부·목적어부·결과/방향 전치사구를 통사 단위로 나눕니다.
  3) 괄호 내 나열 요소: `(travel, accommodation, retail)`처럼 괄호 내부는 절대 쪼개지 않고 하나의 온전한 의미 덩어리로 보존합니다.
  4) 관계절·분사구문·대조구문: `who ...`, `coupled with ...`, `rather than ...`, `supporting ...` 등 수식 절·구를 자연스러운 시작 경계에서 분리합니다.

[2단계: 전체 통번역 선행 및 전수 의미 보존(Zero-Omission) 1:1 매핑]
- 청크를 개별 번역하기 전에 지문 전체의 학술·시사·문학적 어조(Register)와 논리 구조를 파악하여 자연스러운 한국어 문장 전체 통번역(`fullKor`)을 먼저 완성하십시오.
- 완성된 `fullKor`의 어조와 문맥을 유지한 채, `engChunks[i]`와 `korChunks[i]`가 모든 인덱스 `i`에서 정확히 1:1 의미 단위로 대응하도록 매핑하십시오.
- **전수 의미 보존(Zero-Omission)**: 원문 `engChunks[i]`의 명사구, 동사구, 형용사, 부사, 전치사구, 접속·수식 요소, 숫자·비율, 그리고 괄호 `( ... )` 안의 모든 나열 항목을 단 하나도 빠뜨리거나 임의 축약하지 말고 `korChunks[i]`에 온전히 번역하십시오.
  - 예: `(travel, accommodation, retail)` -> `(여행, 숙박, 소매업)` (항목 누락 금지)
  - 예: `in order to develop` -> `발전시키기 위해` (`순서에서` 등 단어 직역 및 동사 누락 금지)
  - 예: `coupled with high-profile events` -> `주목도 높은 대형 행사들과 맞물려` (`높은 프로필`, `짝지어진` 등 기계 직역 금지)
  - 예: `in inbound visitor numbers` -> `해외 유입 방문객 수에서의` (`안에 방문객` 등 오역 금지)
- 각 `korChunks[i]`는 빈 문자열(`""`)이거나 조사 한 글자(`을`, `를`, `의`, `에`, `외` 등), 특수기호(`&`, `/`, `//`) 단독, 번역되지 않은 영어 구문이어서는 안 됩니다. 반드시 독립된 의미 호흡을 갖춘 자연스러운 한국어 구(Phrase)/어절로 작성하십시오.

[3단계: 골드 스탠다드 Few-Shot Reference (모든 신규 지문에 동일한 정밀도로 일반화)]
아래 예시들의 청크 분할 입자 크기, 도치·생략 처리, 수식어구 및 괄호 전수 보존, 자연스러운 직독직해 어조를 기준 삼아 어떤 주제의 신규 영어 지문이 들어와도 동일하게 적용하십시오.

- Few-Shot 1 (5형식 구문 & 병렬 전치사구):
  입력: `The economic benefit / of culturtainment / makes it attractive / to politicians / and policy makers alike. //`
  출력:
  {"fullKor":"컬처테인먼트의 경제적 이득은 정치인들과 정책 입안자들 모두에게 그것을 매력적인 요소로 만든다.","engChunks":["The economic benefit","of culturtainment","makes it attractive","to politicians","and policy makers alike."],"korChunks":["경제적 이득은","컬처테인먼트가 창출하는","그것을 매력적인 요소로 만든다","정치인들에게","그리고 정책 입안자들 모두에게도 마찬가지로."]}

- Few-Shot 2 (도치·생략 구문 & 목적 to부정사구 + 복합 수식어구):
  입력: `New venues have expanded rapidly, / and with them / new culturtainment experiences / have emerged / in order to develop / celebrations and commemorations / into larger and more high-profile events. //`
  출력:
  {"fullKor":"새로운 문화 공간들이 빠르게 확장되었고, 그와 함께 기념 행사들과 추모·기념 의식들을 더 크고 세간의 이목을 끄는 대형 행사들로 발전시키기 위해 새로운 컬처테인먼트 경험들이 등장해 왔다.","engChunks":["New venues have expanded rapidly,","and with them","new culturtainment experiences","have emerged","in order to develop","celebrations and commemorations","into larger and more high-profile events."],"korChunks":["새로운 문화 공간들이 빠르게 확장되었고,","그와 함께","새로운 컬처테인먼트 경험들이","등장해 왔다","발전시키기 위해","기념 행사들과 추모·기념 의식들을","더 크고 세간의 이목을 끄는 대형 행사들로."]}

- Few-Shot 3 (분사구문 & 괄호 내 나열 요소 전수 보존):
  입력: `A potential increase / in inbound visitor numbers / coupled with high-profile events / can boost related sectors / (travel, accommodation, retail) / across the local economy. //`
  출력:
  {"fullKor":"주목도 높은 대형 행사들과 맞물린 해외 유입 방문객 수의 잠재적 증가는 지역 경제 전반에 걸쳐 관련 산업 부문들(여행, 숙박, 소매업)을 활성화할 수 있다.","engChunks":["A potential increase","in inbound visitor numbers","coupled with high-profile events","can boost related sectors","(travel, accommodation, retail)","across the local economy."],"korChunks":["잠재적인 증가는","해외 유입 방문객 수에서의","주목도 높은 대형 행사들과 맞물려","관련 산업 부문들을 활성화할 수 있다","(여행, 숙박, 소매업)","지역 경제 전반에 걸쳐."]}

- Few-Shot 4 (범용 일반화 예시 — 과학·인문 지문의 관계절·대조·분사구문·괄호 나열):
  입력: `Researchers / who examine cognitive habits / emphasize / that deliberate practice, / rather than passive repetition, / reshapes neural pathways / supporting long-term skills (attention, memory, reasoning). //`
  출력:
  {"fullKor":"인지적 습관을 탐구하는 연구자들은 수동적인 반복이 아니라 의도적인 연습이 장기적인 역량들(주의력, 기억력, 추론 능력)을 뒷받침하는 신경 경로를 재구성한다는 점을 강조한다.","engChunks":["Researchers","who examine cognitive habits","emphasize","that deliberate practice,","rather than passive repetition,","reshapes neural pathways","supporting long-term skills (attention, memory, reasoning)."],"korChunks":["연구자들은","인지적 습관을 탐구하는","강조한다","의도적인 연습이","수동적인 반복이 아니라","신경 경로를 재구성한다는 점을","장기적인 역량들(주의력, 기억력, 추론 능력)을 뒷받침하는."]}

[4단계: JSON 스키마 및 정합성 엄수]
- 반드시 `{"sentences":[{"fullKor":"...","engChunks":[...],"korChunks":[...]}]}` 형태의 단일 JSON 객체만 출력하십시오.
- 모든 문장에서 `engChunks.length === korChunks.length`가 성립해야 하며, 어느 배열에도 빈 문자열(`""`)을 허용하지 않습니다."""

TRANSLATE_RESPONSE_SCHEMA = {
    "type": "object",
    "properties": {
        "sentences": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "fullKor": {"type": "string"},
                    "engChunks": {"type": "array", "items": {"type": "string"}},
                    "korChunks": {"type": "array", "items": {"type": "string"}},
                },
                "required": ["fullKor", "engChunks", "korChunks"],
            },
        }
    },
    "required": ["sentences"],
}

SUMMARY_SYSTEM_INSTRUCTION = """당신은 영어 지문 전체를 한국어 한 문장으로 압축하는 핵심 요약 엔진입니다.
개별 문장을 순서대로 옮기거나 나열하지 마십시오. 지문 전체의 주제와 중심 주장만 내부적으로 파악한 뒤, 그 둘을 하나의 응축된 문장으로 추상화하십시오.
생성되는 핵심 요약(Core Summary) 데이터는 다중 문장(Multi-sentence)이나 불릿 포인트 형태를 엄격히 금지하며, 반드시 하나의 완결된 단문(Single Sentence ending with a period '.')으로만 구성되어야 합니다.
summary와 gist는 그 단문과 같은 값이어야 합니다.
JSON 객체만 반환하고, summary 값 안에는 마침표가 맨 끝에 하나만 있어야 합니다."""

GRADE_CALIBRATION_PROFILES = {
    "G1": {
        "label": "고1 전국연합학력평가 (기초·핵심 논지 파악)",
        "target_level": "고등학교 1학년 학력평가 수준 (CEFR B1~B2 초입)",
        "syntax_lexis": (
            "핵심 논지 파악 중심으로 문항을 설계하고, 비교적 직관적인 구문(기본 관계절, 부사절, to부정사구)과 "
            "고1 필수 어휘를 사용하여 패러프레이징(Paraphrasing)하십시오."
        ),
        "distractor_rule": (
            "명확한 문맥 단서(핵심어 반복, 직관적 인과 관계)를 기반으로 정답을 도출할 수 있도록 구성하고, "
            "오답 선지(①~⑤)는 지문 주제와 반대되거나 지문에 언급되지 않은 무관한 진술로 명확히 구분되게 설계하십시오."
        ),
    },
    "G2": {
        "label": "고2 전국연합학력평가 (중상 난이도·논리 관계 추론)",
        "target_level": "고등학교 2학년 학력평가 수준 (CEFR B2)",
        "syntax_lexis": (
            "복합문, 분사구문, 관계대명사절, 추상 어휘 비중을 확대하고, 원문 핵심 표현을 상위 개념의 학술 어휘로 "
            "치환(Paraphrasing)하여 빈칸 및 선지를 구성하십시오."
        ),
        "distractor_rule": (
            "지문 내 논리적 대조(however, whereas, instead) 및 인과(therefore, consequently) 단서를 활용해야 풀리도록 설계하고, "
            "오답 선지(①~⑤)는 지문 속 어휘를 일부 차용하되 인과 방향이나 주체-대상을 비튼 중상 난이도 매력적 오답으로 구성하십시오."
        ),
    },
    "G3": {
        "label": "고3 대학수학능력시험·평가원 모의평가 (수능 실전·고난도 추상 추론)",
        "target_level": "고등학교 3학년 수능 및 평가원 모의고사 실전 킬러/준킬러 문항 수준 (CEFR B2+~C1)",
        "syntax_lexis": (
            "고난도 추상 개념, 명사구 압축(Nominalization), 복합 관계절·도치·분사구문 등 정교한 학술 구문을 활용하고, "
            "원문 표현을 그대로 복사하지 않고 고차원적 추상 명사구나 함축적 구문으로 재진술(Re-statement)하여 빈칸과 선지를 설계하십시오."
        ),
        "distractor_rule": (
            "접속부사, 지시어(this, such, these), 대명사, 정관사(the) 등 미세한 응집성(Coherence) 단서 기반의 정교한 논리 추론을 요구하도록 설계하십시오. "
            "오답 선지(①~⑤)는 지문의 핵심 키워드를 교묘히 포함하면서 부분적 사실 왜곡, 과도한 일반화, 양극단 논리 전도(Polarity Inversion)를 활용한 "
            "최고 난도의 매력적 오답(High-plausibility Distractors)으로 정교하게 설계하십시오."
        ),
    },
}

TRANSFORM_QUESTION_TYPES = ("blank", "ordering", "topic_sentence")

EXPLANATION_OBJECT_SCHEMA = {
    "type": "object",
    "properties": {
        "passageClues": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "quote": {"type": "string"},
                    "translation": {"type": "string"},
                    "analysis": {"type": "string"},
                },
                "required": ["quote", "translation", "analysis"],
            },
        },
        "stepByStepReasoning": {
            "type": "array",
            "items": {"type": "string"},
        },
        "distractorAnalysis": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "choiceNumber": {"type": "integer"},
                    "choiceTranslation": {"type": "string"},
                    "isCorrect": {"type": "boolean"},
                    "verdictTag": {"type": "string"},
                    "reason": {"type": "string"},
                },
                "required": ["choiceNumber", "choiceTranslation", "isCorrect", "verdictTag", "reason"],
            },
        },
    },
    "required": ["passageClues", "stepByStepReasoning", "distractorAnalysis"],
}

TRANSFORM_RESPONSE_SCHEMA = {
    "type": "object",
    "properties": {
        "transcript": {"type": "string"},
        "gradeLevel": {"type": "string"},
        "gradeLabel": {"type": "string"},
        "blank": {
            "type": "object",
            "properties": {
                "questionType": {"type": "string"},
                "instruction": {"type": "string"},
                "passage": {"type": "string"},
                "options": {"type": "array", "items": {"type": "string"}},
                "answer": {"type": "integer"},
                "clue": {"type": "string"},
                "explanation": EXPLANATION_OBJECT_SCHEMA,
            },
            "required": ["questionType", "instruction", "passage", "options", "answer", "clue", "explanation"],
        },
        "ordering": {
            "type": "object",
            "properties": {
                "questionType": {"type": "string"},
                "instruction": {"type": "string"},
                "intro": {"type": "string"},
                "sentences": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "properties": {
                            "label": {"type": "string"},
                            "text": {"type": "string"},
                        },
                        "required": ["label", "text"],
                    },
                },
                "options": {"type": "array", "items": {"type": "string"}},
                "answer": {"type": "integer"},
                "clue": {"type": "string"},
                "explanation": EXPLANATION_OBJECT_SCHEMA,
            },
            "required": ["questionType", "instruction", "intro", "sentences", "options", "answer", "clue", "explanation"],
        },
        "topic_sentence": {
            "type": "object",
            "properties": {
                "questionType": {"type": "string"},
                "instruction": {"type": "string"},
                "passage": {"type": "string"},
                "logicStructure": {"type": "string"},
                "options": {"type": "array", "items": {"type": "string"}},
                "answer": {"type": "integer"},
                "clue": {"type": "string"},
                "explanation": EXPLANATION_OBJECT_SCHEMA,
            },
            "required": ["questionType", "instruction", "passage", "logicStructure", "options", "answer", "clue", "explanation"],
        },
    },
    "required": ["gradeLevel", "gradeLabel", "blank", "ordering", "topic_sentence"],
}


def normalize_grade_level(raw_grade):
    code = str(raw_grade or "").strip().upper()
    if code in ("G1", "1", "고1", "HIGH1"):
        return "G1"
    if code in ("G2", "2", "고2", "HIGH2"):
        return "G2"
    return "G3"


def build_transform_system_instruction(grade_level="G3"):
    code = normalize_grade_level(grade_level)
    profile = GRADE_CALIBRATION_PROFILES[code]
    min_words = "3~6단어" if code == "G1" else "4~8단어" if code == "G2" else "5~10단어"
    return f"""당신은 대한민국 대학수학능력시험(CSAT) 및 전국연합학력평가(모의고사) 영어 영역 출제위원이자 자기주도학습 심층 해설 집필자입니다.
제공된 영어 지문을 분석하여 [{profile['label']}] 기준에 부합하는 최고 품질의 수능·모의고사 표준 변형 문제 **3종 고유 유형 세트**를 JSON 형식으로만 출제하십시오.

[0. 출제 유형 중복 금지 제약 (Unique Type Constraint — 3종 1세트)]
- 반드시 다음 3가지 고유 유형(`questionType`)을 중복 없이 정확히 1문항씩, 총 3문항 출제해야 합니다:
  1) `blank`: 빈칸 추론 (Blank Inference) 1문항
  2) `ordering`: 글의 순서 배열 (Sentence/Paragraph Ordering) 1문항
  3) `topic_sentence`: 주제문 찾기 (Topic Sentence Identification) 1문항
- 동일 유형을 2문항 이상 중복 생성하는 것을 엄격히 금지합니다.

[1. 학년별 난이도 차등화 기준 (Grade-Adaptive Difficulty Calibration: {code})]
- 목표 수준: {profile['target_level']}
- 구문 및 어휘 설계: {profile['syntax_lexis']}
- 매력적 오답(Distractor) 설계: {profile['distractor_rule']}

[2. 유형 1 — `blank` (고난도 빈칸 추론, 수능 32~34번 표준 포맷)]
- `questionType`: 반드시 `"blank"`
- `instruction`: "[{code} 빈칸 추론] 다음 빈칸에 들어갈 말로 가장 적절한 것을 고르시오."
- **단순 어휘 빈칸 및 원형 노출 절대 금지**:
  - `The ________ benefit of...`처럼 단일 단어(1~2단어) 어휘 삽입이나 원문 단어를 그대로 베껴 넣는 저난이도 빈칸을 절대 출제하지 마십시오.
  - 지문의 핵심 논지, 인과·대조 관계, 추상적 함의가 응집된 **핵심 명사구·동사구·절 또는 논리적 결론 구간({min_words} 이상)**을 정확히 한 곳만 `________` (언더스코어 8개)로 빈칸 처리하십시오.
  - 빈칸의 정답은 학년 수준에 맞게 추상화·패러프레이징(Paraphrasing)하여 구성하십시오.
- `options`: 5지선다(인덱스 0~4가 ①~⑤에 대응) 영어 선지 5개. **모든 선지는 {min_words} 길이의 구/절 단위로 품사·시제·수 일치·문법 구조가 완벽히 평행(Parallel Structure)**해야 하며, 앞에 번호(①, 1.)를 붙이지 마십시오.
- `answer`: 1~5 정수 (`options[answer - 1]`이 실제 정답).

[3. 유형 2 — `ordering` (글의 순서 배열, 수능 36~37번 표준 포맷)]
- `questionType`: 반드시 `"ordering"`
- `instruction`: "[{code} 순서 배열] 주어진 글 다음에 이어질 글의 순서로 가장 적절한 것을 고르시오."
- `intro`: 지문의 도입 문장(또는 첫 단락).
- `sentences`: 이어질 본문을 논리적 호흡에 따라 (A), (B), (C) 3개 블록(`[{{"label":"A","text":"..."}},{{"label":"B","text":"..."}},{{"label":"C","text":"..."}}]`)으로 나누되, **절대 원래 순서(A-B-C) 그대로 배치하지 말고 반드시 섞어서(예: B-A-C, C-A-B, B-C-A, C-B-A 중 하나)** 배치하십시오.
- `options`: 수능 표준 5지선다 배열 조합 5개(예: `["(A)-(C)-(B)", "(B)-(A)-(C)", "(B)-(C)-(A)", "(C)-(A)-(B)", "(C)-(B)-(A)"]`).
- `answer`: 1~5 정수 (원문 논리 순서와 일치하는 보기 번호).

[4. 유형 3 — `topic_sentence` (주제문 찾기, 수능 22~24번·주제문 추론 표준 포맷)]
- `questionType`: 반드시 `"topic_sentence"`
- `instruction`: "[{code} 주제문 찾기] 다음 글의 핵심 주장을 가장 잘 나타내는 주제문(Topic Sentence)으로 가장 적절한 것을 고르시오."
- `passage`: 지문 원문 전체를 유지하여 제시하십시오.
- `logicStructure`: 지문의 논리적 전개 구조를 간결하게 요약(예: "현상 제시 → 경제적·정치적 파급 효과 분석 → 정책적 매력성 결론").
- `options`: 지문 전체의 중심 생각과 핵심 주장을 포괄하는 **완결된 영어 단문(Topic Sentence) 5개**. 정답 1개는 지문 전체의 핵심 주장을 정확히 포괄하는 패러프레이징 문장이어야 하며, 오답 4개는 지엽적 세부(범위 축소), 과도한 일반화(범위 이탈), 핵심 인과·태도 왜곡(인과 역전/왜곡), 지문 어휘만 차용한 무관한 주장(본문 미언급)으로 정교하게 설계하십시오.
- `answer`: 1~5 정수.

[5. 본문 기반 근거 추출(Extractive Evidence Grounding) 및 구조화 해설 엄수 규칙 — 최우선 제약]
- **추상적·범용적 템플릿 해설 절대 금지**:
  - `"앞 문장들이 전개한 논리적 흐름을 종합할 때"`, `"나머지 선지들은 논리 방향을 반대로 뒤집거나"`, `"문맥상 가장 자연스럽게 핵심 주장을 완성하며"`, `"필자의 태도를 왜곡하거나 지문 범위를 벗어난 오답입니다"` 같은 추상적이고 어떤 지문에나 붙일 수 있는 범용적 문구를 **절대 출력하지 마십시오**.
- 모든 문항(`blank`, `ordering`, `topic_sentence`)의 `explanation`은 반드시 아래 3개 구조화 필드로 채워야 합니다:
  1) `passageClues` (배열, **최소 2개 권장, 최소 1개 필수**):
     - `quote`: **입력된 원문 지문(`지문`)에 실제로 등장하는 영어 핵심 단서 문장 또는 구절을 단 한 글자도 바꾸지 말고 원문 그대로(verbatim) 직접 인용**하십시오. 원문에 없는 영어 문장을 지어내는 것(환각)을 엄격히 금지합니다.
     - `translation`: 인용한 영어 구절의 정확한 한국어 해석.
     - `analysis`: 해당 구절이 지문에서 수행하는 논리적 역할(인과, 대조, 재진술/패러프레이징, 예시, 지시어·연결어 고리 등)과 정답 도출에 미치는 구체적 의미 분석.
  2) `stepByStepReasoning` (문자열 배열, **2~4단계**):
     - 위에서 인용한 본문 단서(`quote`)의 구체적 내용을 직접 언급하면서, 어떻게 정답 선지로 논리적으로 연결되는지 단계별로 설명하십시오.
     - `blank`: 빈칸 전후 문맥과 인용 단서 간의 인과·대조·재진술 호응 관계를 구체적으로 연결.
     - `ordering`: 도입 글 → 첫 번째 단락 → 두 번째 단락 → 마지막 단락으로 이어지는 구체적 지시어(`this`, `these`, `such`), 대명사, 정관사(`the`), 연결어 고리를 원문 표현을 들어 단계별로 증명.
     - `topic_sentence`: 지문의 도입-전개-결론 흐름을 바탕으로 정답 선지가 글 전체의 주제를 포괄하는 이유를 구체적으로 설명.
  3) `distractorAnalysis` (객체 배열, **반드시 1번~5번 선지 5개 전부 1:1 분석**):
     - 각 원소는 `choiceNumber`(1~5), `choiceTranslation`(해당 선지의 자연스러운 한국어 해석 — 순서 배열은 해당 배열 순서를 한국어 핵심 흐름으로 요약), `isCorrect`(정답 여부, 정확히 1개만 `true`이며 `answer`와 일치), `verdictTag`(`"정답"`, `"인과 역전"`, `"범위 이탈"`, `"본문 미언급"`, `"지엽적 세부"`, `"논리 왜곡"`, `"연결 고리 단절"` 등 구체적 판정 태그), `reason`(정답 선지가 본문 단서와 어떻게 정확히 호응하는지, 그리고 오답 선지 4개가 각각 **본문의 어떤 구체적 내용과 어떻게 어긋나는지** 1:1 상세 해설)을 반드시 포함해야 합니다."""


def read_env_value(name):
    if not ENV_PATH.is_file():
        return ""
    try:
        lines = ENV_PATH.read_text(encoding="utf-8").splitlines()
    except OSError:
        return ""
    for line in lines:
        text = line.strip()
        if not text or text.startswith("#") or "=" not in text:
            continue
        key, value = text.split("=", 1)
        if key.strip() != name:
            continue
        return value.strip().strip('"').strip("'")
    return ""


def gemini_key():
    file_key = read_env_value("GEMINI_API_KEY")
    if file_key:
        return file_key
    return os.environ.get("GEMINI_API_KEY", "").strip()


def mask_api_key(key):
    raw = str(key or "").strip()
    if not raw:
        return "(미설정)"
    if len(raw) <= 10:
        return raw[:2] + "***"
    return f"{raw[:6]}...{raw[-4:]} (len={len(raw)})"


def resolve_gemini_model(raw_model=None):
    env_model = read_env_value("GEMINI_MODEL") or os.environ.get("GEMINI_MODEL", "").strip()
    candidate = str(raw_model or env_model or DEFAULT_MODEL).strip()
    if candidate in MODEL_ALIASES:
        mapped = MODEL_ALIASES[candidate]
        print(f"[Model Routing] 비표준 모델명 '{candidate}' -> '{mapped}' 자동 매핑", flush=True)
        return mapped
    if not MODEL_RE.match(candidate):
        return DEFAULT_MODEL
    return candidate


def validate_env_and_key():
    file_exists = ENV_PATH.is_file()
    file_key = read_env_value("GEMINI_API_KEY")
    env_key = os.environ.get("GEMINI_API_KEY", "").strip()
    active_key = file_key or env_key
    source = ".env 파일" if file_key else ("환경변수(OS)" if env_key else "없음")
    looks_valid_format = bool(re.match(r"^(AIza[0-9A-Za-z_-]{30,}|AQ\.[0-9A-Za-z._-]{25,})$", active_key))
    warning = ""
    if not active_key:
        warning = "GEMINI_API_KEY가 비어 있습니다."
    elif not looks_valid_format:
        warning = (
            f"키 접두사({active_key[:4]!r})가 표준 Google AI Studio API 키 형식(AIza... 또는 AQ....)과 다릅니다. "
            "인증 실패(400/401/403) 가능성을 확인하세요."
        )
    info = {
        "envFilePath": str(ENV_PATH),
        "envFileExists": file_exists,
        "keyLoaded": bool(active_key),
        "keySource": source,
        "maskedKey": mask_api_key(active_key),
        "looksValidKeyFormat": looks_valid_format,
        "configuredModel": resolve_gemini_model(),
        "warning": warning,
    }
    print(
        f"[API Key Check] source={source} | env_exists={file_exists} | "
        f"key={info['maskedKey']} | model={info['configuredModel']}",
        flush=True,
    )
    if warning:
        print(f"[API Key Warning] {warning}", flush=True)
    return info


def ping_gemini_api(model=None):
    key_info = validate_env_and_key()
    key = gemini_key()
    target_model = resolve_gemini_model(model)
    if not key:
        return {
            "ok": False,
            "status": 503,
            "latencyMs": 0.0,
            "model": target_model,
            "keyInfo": key_info,
            "error": "GEMINI_API_KEY가 설정되지 않았습니다.",
        }
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{target_model}"
    req = urllib.request.Request(
        url,
        headers={
            "x-goog-api-key": key,
            "Cache-Control": "no-store",
        },
        method="GET",
    )
    started = time.perf_counter()
    try:
        with urllib.request.urlopen(req, timeout=15, context=url_context()) as response:
            raw_body = response.read().decode("utf-8", "replace")
            latency_ms = round((time.perf_counter() - started) * 1000, 2)
            status = getattr(response, "status", 200) or 200
            print(
                f"[Gemini Ping] HTTP {status} OK | latency={latency_ms}ms | model={target_model}",
                flush=True,
            )
            parsed = json.loads(raw_body) if raw_body.strip() else {}
            return {
                "ok": True,
                "status": status,
                "latencyMs": latency_ms,
                "model": target_model,
                "modelDisplayName": parsed.get("displayName", ""),
                "keyInfo": key_info,
            }
    except urllib.error.HTTPError as error:
        latency_ms = round((time.perf_counter() - started) * 1000, 2)
        raw_err = error.read().decode("utf-8", "replace")
        print(
            f"[Gemini Ping Error] HTTP {error.code} | latency={latency_ms}ms | model={target_model}\n"
            f"[Raw Error Payload] {raw_err}",
            flush=True,
        )
        print(traceback.format_exc(), flush=True)
        return {
            "ok": False,
            "status": error.code,
            "latencyMs": latency_ms,
            "model": target_model,
            "keyInfo": key_info,
            "error": public_error(raw_err),
            "rawError": raw_err,
        }
    except Exception as error:
        latency_ms = round((time.perf_counter() - started) * 1000, 2)
        print(f"[Gemini Ping Exception] latency={latency_ms}ms | error={error}", flush=True)
        print(traceback.format_exc(), flush=True)
        return {
            "ok": False,
            "status": 502,
            "latencyMs": latency_ms,
            "model": target_model,
            "keyInfo": key_info,
            "error": str(error),
        }


def run_test_inference(sample_sentence=None, model=None):
    sentence = str(sample_sentence or HEALTHCHECK_SAMPLE_SENTENCE).strip()
    chunks = HEALTHCHECK_SAMPLE_CHUNKS if sentence == HEALTHCHECK_SAMPLE_SENTENCE else [sentence]
    target_model = resolve_gemini_model(model)
    key = gemini_key()
    ping_result = ping_gemini_api(target_model)
    if not key:
        return {
            "ok": False,
            "status": 503,
            "model": target_model,
            "ping": ping_result,
            "error": "GEMINI_API_KEY가 비어 있습니다.",
        }
    user_prompt = (
        "다음 영어 문장을 직독직해 JSON으로 변환하세요.\n"
        f"1번 문장 (총 {len(chunks)}개 청크): {json.dumps(chunks, ensure_ascii=False)}\n\n"
        f'지문:\n"""\n{" / ".join(chunks)}\n"""'
    )
    body = {
        "systemInstruction": {"parts": [{"text": SYSTEM_INSTRUCTION}]},
        "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
        "generationConfig": {
            "temperature": 0.2,
            "responseMimeType": "application/json",
            "responseSchema": TRANSLATE_RESPONSE_SCHEMA,
        },
    }
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{target_model}:generateContent"

    def make_request():
        return urllib.request.Request(
            url,
            data=json.dumps(body).encode("utf-8"),
            headers={
                "Content-Type": "application/json",
                "x-goog-api-key": key,
                "Cache-Control": "no-store",
            },
            method="POST",
        )

    print(
        f"\n========== [Gemini Test Inference 시작] ==========\n"
        f"- Model: {target_model}\n"
        f"- Endpoint: {url}\n"
        f"- Sample Sentence: {sentence}\n"
        f"- Chunks ({len(chunks)}): {chunks}",
        flush=True,
    )
    started = time.perf_counter()
    try:
        data = call_gemini_with_backoff(make_request)
        latency_ms = round((time.perf_counter() - started) * 1000, 2)
        raw_json_str = json.dumps(data, ensure_ascii=False)
        print(
            f"[Gemini Test Inference Response] HTTP 200 OK | latency={latency_ms}ms\n"
            f"[Raw JSON Response]\n{raw_json_str}",
            flush=True,
        )
        text, tokens = read_gemini_payload(data)
        normalized_text = prepare_model_text(text, "translate")
        schema_valid = response_is_complete(normalized_text, "translate")
        parsed_model_output = None
        try:
            parsed_model_output = json.loads(normalized_text)
        except json.JSONDecodeError:
            parsed_model_output = normalized_text
        print(
            f"[Gemini Test Inference Validation] schema_valid={schema_valid} | tokens={tokens}\n"
            f"[Normalized Output] {normalized_text}\n"
            f"==================================================\n",
            flush=True,
        )
        return {
            "ok": schema_valid,
            "status": 200,
            "latencyMs": latency_ms,
            "model": target_model,
            "tokens": tokens,
            "schemaValid": schema_valid,
            "sampleSentence": sentence,
            "sampleChunks": chunks,
            "ping": ping_result,
            "modelOutput": parsed_model_output,
            "rawResponse": data,
        }
    except GeminiRequestError as error:
        latency_ms = round((time.perf_counter() - started) * 1000, 2)
        print(
            f"[Gemini Test Inference Failed] HTTP {error.status} | latency={latency_ms}ms | detail={error.detail}\n"
            f"==================================================\n",
            flush=True,
        )
        return {
            "ok": False,
            "status": error.status,
            "latencyMs": latency_ms,
            "model": target_model,
            "sampleSentence": sentence,
            "sampleChunks": chunks,
            "ping": ping_result,
            "error": error.detail,
            "rawError": getattr(error, "raw_body", ""),
        }
    except Exception as error:
        latency_ms = round((time.perf_counter() - started) * 1000, 2)
        print(f"[Gemini Test Inference Exception] latency={latency_ms}ms | error={error}", flush=True)
        print(traceback.format_exc(), flush=True)
        return {
            "ok": False,
            "status": 502,
            "latencyMs": latency_ms,
            "model": target_model,
            "sampleSentence": sentence,
            "sampleChunks": chunks,
            "ping": ping_result,
            "error": str(error),
        }


def url_context():
    paths = []
    if os.environ.get("SSL_CERT_FILE"):
        paths.append(os.environ["SSL_CERT_FILE"])
    if os.uname().sysname == "Darwin":
        paths.append("/etc/ssl/cert.pem")
    default_file = ssl.get_default_verify_paths().openssl_cafile
    if default_file:
        paths.append(default_file)
    seen = []
    for path in paths:
        if not path or path in seen or not os.path.isfile(path) or os.path.getsize(path) <= 0:
            continue
        seen.append(path)
        try:
            return ssl.create_default_context(cafile=path)
        except ssl.SSLError:
            continue
    return ssl.create_default_context()


def public_error(text):
    raw = str(text or "")
    key = gemini_key()
    if key:
        raw = raw.replace(key, "")
    raw = re.sub(r"\s+", " ", raw).strip()
    return raw[:300] or "Gemini 요청이 실패했습니다."


class FolioHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()

    def _blocked(self):
        path = self.path.split("?", 1)[0]
        return path in ("/.env", "/.env.local") or path.endswith("/.env")

    def _json(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_HEAD(self):
        if self._blocked():
            self.send_error(404)
            return
        super().do_HEAD()

    def do_GET(self):
        if self._blocked():
            self.send_error(404)
            return
        parsed_url = urllib.parse.urlsplit(self.path)
        route = parsed_url.path
        query = urllib.parse.parse_qs(parsed_url.query)
        if route == "/api/gemini/status":
            key = gemini_key()
            self._json(200, {"configured": bool(key), "model": resolve_gemini_model()})
            return
        if route in ("/api/gemini/health", "/api/health"):
            model_param = (query.get("model") or [None])[0]
            sentence_param = (query.get("sentence") or [None])[0]
            ping_only = (query.get("ping") or ["0"])[0] in ("1", "true", "yes")
            if ping_only:
                report = ping_gemini_api(model=model_param)
            else:
                report = run_test_inference(sample_sentence=sentence_param, model=model_param)
            http_status = 200 if report.get("ok") else (report.get("status") or 502)
            self._json(http_status, report)
            return
        super().do_GET()

    def do_POST(self):
        if self.path.split("?", 1)[0] != "/api/gemini":
            self.send_error(404)
            return
        key = gemini_key()
        if not key:
            self._json(503, {"error": "GEMINI_API_KEY가 비어 있습니다."})
            return
        length = int(self.headers.get("Content-Length", "0") or 0)
        if length < 0 or length > MAX_BODY:
            self._json(413, {"error": "요청이 너무 큽니다."})
            return
        raw = self.rfile.read(length) if length else b""
        try:
            payload = json.loads(raw.decode("utf-8"))
        except (UnicodeError, json.JSONDecodeError):
            self._json(400, {"error": "요청 JSON을 읽지 못했습니다."})
            return
        if not isinstance(payload, dict):
            self._json(400, {"error": "요청 JSON을 읽지 못했습니다."})
            return
        model = resolve_gemini_model(payload.get("model"))
        try:
            temperature = float(payload.get("temperature", 0.2))
        except (TypeError, ValueError):
            temperature = 0.2
        temperature = max(0.0, min(temperature, 1.0))
        parts = []
        image = payload.get("image") if isinstance(payload.get("image"), dict) else None
        if image and image.get("base64") and image.get("mime"):
            parts.append({
                "inline_data": {
                    "mime_type": str(image.get("mime")),
                    "data": str(image.get("base64"))
                }
            })
        user_text = str(payload.get("user") or "")
        grade_level = normalize_grade_level(
            payload.get("gradeLevel") or payload.get("difficulty") or "G3"
        )
        parts.append({"text": user_text})
        print(f"Gemini 요청 1회 (len={len(user_text)}, gradeLevel={grade_level})", flush=True)
        generation = {"temperature": temperature, "responseMimeType": "application/json"}
        schema = payload.get("schema")
        system_text = str(payload.get("system") or "")
        summary_request = "핵심 요약" in user_text or "단일 문장" in user_text
        transform_request = not summary_request and (
            "변형 문제" in user_text
            or "빈칸에 들어갈 말" in user_text
            or "이어질 글의 순서" in user_text
            or "주제문" in user_text
            or payload.get("task") == "transform"
        )
        translate_request = not summary_request and not transform_request and (
            isinstance(schema, dict) or "직독직해" in user_text or "engChunks" in user_text
        )
        if summary_request:
            system_text = SUMMARY_SYSTEM_INSTRUCTION
        elif transform_request:
            system_text = build_transform_system_instruction(grade_level)
            schema = TRANSFORM_RESPONSE_SCHEMA
        elif translate_request:
            system_text = SYSTEM_INSTRUCTION
            schema = TRANSLATE_RESPONSE_SCHEMA
        if isinstance(schema, dict):
            generation["responseSchema"] = schema
        body = {
            "systemInstruction": {"parts": [{"text": system_text}]},
            "contents": [{"role": "user", "parts": parts}],
            "generationConfig": generation
        }
        url = "https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent"
        kind = (
            "summary"
            if summary_request
            else "transform"
            if transform_request
            else "translate"
            if translate_request
            else "other"
        )

        source_passage = extract_source_passage(payload, user_text)

        def make_request():
            return urllib.request.Request(
                url,
                data=json.dumps(body).encode("utf-8"),
                headers={
                    "Content-Type": "application/json",
                    "x-goog-api-key": key,
                    "Cache-Control": "no-store"
                },
                method="POST"
            )

        outcome = gemini_with_retry(make_request, kind, source_passage=source_passage)
        if outcome.get("error"):
            self._json(outcome.get("status") or 502, {"error": outcome["error"]})
            return
        self._json(200, {"text": outcome["text"], "tokens": outcome["tokens"]})


RETRY_STATUSES = {408, 500, 502, 504}
RATE_LIMIT_STATUSES = {429, 503}
RATE_LIMIT_DELAYS = (1, 2, 4)
REQUEST_GAP = 0.5
_gemini_pace_lock = threading.Lock()
_next_gemini_at = 0.0


class GeminiRequestError(Exception):
    def __init__(self, status, detail, raw_body=""):
        super().__init__(detail)
        self.status = status
        self.detail = detail
        self.raw_body = raw_body


def pace_gemini_requests():
    global _next_gemini_at
    with _gemini_pace_lock:
        now = time.monotonic()
        slot = max(now, _next_gemini_at)
        _next_gemini_at = slot + REQUEST_GAP
        delay = slot - now
    if delay > 0:
        time.sleep(delay)


def call_gemini_with_backoff(make_request):
    for attempt in range(4):
        pace_gemini_requests()
        req = make_request()
        req_url = getattr(req, "full_url", "")
        started = time.perf_counter()
        try:
            with urllib.request.urlopen(req, timeout=110, context=url_context()) as response:
                raw_text = response.read().decode("utf-8", "replace")
                latency_ms = round((time.perf_counter() - started) * 1000, 2)
                status_code = getattr(response, "status", 200) or 200
                print(
                    f"[Gemini API HTTP {status_code} OK] latency={latency_ms}ms | url={req_url}\n"
                    f"[Gemini Raw JSON Payload] {raw_text}",
                    flush=True,
                )
                return json.loads(raw_text)
        except urllib.error.HTTPError as error:
            latency_ms = round((time.perf_counter() - started) * 1000, 2)
            raw_err = error.read().decode("utf-8", "replace")
            detail = public_error(raw_err)
            print(
                f"[Gemini API HTTPError] status={error.code} | latency={latency_ms}ms | "
                f"attempt={attempt + 1}/4 | url={req_url}\n"
                f"[Gemini Raw Error Payload] {raw_err}",
                flush=True,
            )
            if error.code in (400, 401, 403, 404, 429, 503):
                print(
                    f"[Gemini Stack Trace (HTTP {error.code})]\n{traceback.format_exc()}",
                    flush=True,
                )
            if error.code in RATE_LIMIT_STATUSES and attempt < 3:
                wait = RATE_LIMIT_DELAYS[attempt]
                print("Gemini 일시 오류(Rate Limit/Overload)", error.code, "재시도", attempt + 1, "대기", wait, "초", flush=True)
                time.sleep(wait)
                continue
            raise GeminiRequestError(
                error.code,
                detail or ("API 오류 (" + str(error.code) + ")"),
                raw_body=raw_err,
            ) from error
        except Exception as error:
            latency_ms = round((time.perf_counter() - started) * 1000, 2)
            print(
                f"[Gemini API Network/Unexpected Error] latency={latency_ms}ms | attempt={attempt + 1}/4 | error={error}\n"
                f"{traceback.format_exc()}",
                flush=True,
            )
            raise


def read_gemini_payload(data):
    parts_out = (
        data.get("candidates")
        and data["candidates"][0].get("content", {}).get("parts")
    ) or []
    text = "".join(part.get("text") or "" for part in parts_out if isinstance(part, dict))
    tokens = (data.get("usageMetadata") or {}).get("totalTokenCount") or 0
    if not str(text or "").strip():
        raise ValueError("empty")
    return text, tokens


def clean_eng_chunk(text):
    raw = str(text or "").strip()
    if not raw:
        return ""
    raw = re.sub(r"\s*//+\s*", " ", raw)
    raw = re.sub(r"^\s*/+\s*|\s*/+\s*$", "", raw)
    raw = re.sub(r"\s+/\s+", " ", raw)
    return re.sub(r"\s+", " ", raw).strip()


def is_valid_kor_chunk(text, eng_chunk=""):
    clean = str(text or "").strip()
    if not clean or clean in ("undefined", "null", "번역 대기 중"):
        return False
    if not re.search(r"[가-힣]", clean):
        return False
    if "&" in clean or "//" in clean or re.search(r"(?:^|\s)[/|\\]+(?:\s|$)", clean) or re.fullmatch(r"[\W_]+", clean):
        return False
    # Reject raw untranslated English phrases (2+ consecutive multi-letter words with lowercase letters)
    if re.search(r"(?<![A-Za-z])[A-Za-z]*[a-z][A-Za-z]{2,}\s+[A-Za-z]*[a-z][A-Za-z]{2,}(?![A-Za-z])", clean):
        return False
    stripped = re.sub(r"[.,!?;:\"'“”‘’()\[\]\s]+", "", clean)
    if len(stripped) <= 1 and stripped in ("을", "를", "이", "가", "은", "는", "의", "에", "로", "와", "과", "도", "만", "외", "그"):
        return False
    if stripped in ("그것", "그것을", "그것은", "그것이", "만든다", "한다", "이다", "있다", "없다", "순서에서", "순서로"):
        return False
    eng_raw = str(eng_chunk or "").strip()
    if eng_raw:
        eng_words = re.findall(r"[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*", eng_raw)
        kor_hangul = re.findall(r"[가-힣]", clean)
        if len(eng_words) >= 3 and len(kor_hangul) < 2:
            return False
        if len(eng_words) >= 5 and len(kor_hangul) < 4:
            return False
        if len(eng_words) >= 8 and len(kor_hangul) < 7:
            return False
        if re.search(r"\b(?:in\s+order\s+to|so\s+as\s+to)\b", eng_raw, re.I) and "순서" in clean:
            return False
        if re.search(r"\bhigh[- ]profile\b", eng_raw, re.I) and "높은 프로필" in clean:
            return False
        if re.search(r"\bcoupled\s+with\b", eng_raw, re.I) and "짝지어진" in clean:
            return False
        paren_matches = re.findall(r"\(([^)]+)\)", eng_raw)
        for p_content in paren_matches:
            p_words = re.findall(r"[A-Za-z]+", p_content)
            if len(p_words) >= 2:
                if "(" not in clean and len(kor_hangul) < len(eng_words) * 2:
                    return False
            if "," in p_content:
                eng_commas = p_content.count(",")
                kor_parens = re.findall(r"\(([^)]+)\)", clean)
                if kor_parens:
                    kor_inner = " ".join(kor_parens)
                    kor_items = [bit.strip() for bit in re.split(r"[,·ㆍ/]|(?:\s+및\s+)|(?:\s+와\s+)|(?:\s+과\s+)", kor_inner) if bit.strip()]
                    if len(kor_items) < eng_commas + 1:
                        return False
                elif len(kor_hangul) < (eng_commas + 1) * 2:
                    return False
    return True


def assert_chunk_schema_consistency(eng, kor, full_kor=""):
    if not isinstance(eng, list) or not isinstance(kor, list):
        raise AssertionError("engChunks/korChunks must be arrays")
    if not eng or len(eng) != len(kor):
        raise AssertionError(f"Chunk length mismatch: engChunks={len(eng)}, korChunks={len(kor)}")
    if full_kor and (not re.search(r"[가-힣]", str(full_kor)) or "&" in str(full_kor)):
        raise AssertionError(f"Invalid fullKor pre-translation: {full_kor!r}")
    for idx, (e_part, k_part) in enumerate(zip(eng, kor)):
        e_clean = str(e_part or "").strip()
        k_clean = str(k_part or "").strip()
        if not e_clean:
            raise AssertionError(f"Empty engChunk at index {idx}")
        if not k_clean:
            raise AssertionError(f"Empty korChunk at index {idx}")
        if "//" in e_clean or re.search(r"(?:^|\s)/(?:\s|$)", e_clean):
            raise AssertionError(f"Stray delimiter in engChunk at index {idx}: {e_clean!r}")
        if not is_valid_kor_chunk(k_clean, e_clean):
            raise AssertionError(f"Invalid or omitted korChunk at index {idx} (eng={e_clean!r}): {k_clean!r}")


def assert_translate_passage_coverage(sentences, source_passage=""):
    raw_src = str(source_passage or "").strip()
    if not raw_src or raw_src.startswith("(텍스트 없음"):
        return
    cleaned_src = re.sub(r"\s*//+\s*", " ", raw_src)
    cleaned_src = re.sub(r"\s+/\s+", " ", cleaned_src)
    src_words = re.findall(r"[a-z0-9]+(?:'[a-z0-9]+)?", cleaned_src.lower().replace("’", "'"))
    if len(src_words) < 6:
        return
    combined_eng = " ".join(
        " ".join(str(part or "") for part in (item.get("engChunks") or []))
        for item in sentences
        if isinstance(item, dict)
    )
    out_words = re.findall(r"[a-z0-9]+(?:'[a-z0-9]+)?", combined_eng.lower().replace("’", "'"))
    if len(out_words) < int(len(src_words) * 0.85):
        raise AssertionError(
            f"Omission detected in engChunks: output words={len(out_words)} < 85% of source words={len(src_words)}"
        )
    src_parens = re.findall(r"\(([^)]+)\)", cleaned_src)
    for p_inner in src_parens:
        p_words = re.findall(r"[a-z0-9]+", p_inner.lower())
        if len(p_words) >= 2:
            if not all(w in out_words for w in p_words):
                raise AssertionError(f"Parenthetical group omitted from engChunks: ({p_inner})")


def normalize_question_type(raw_type):
    key = str(raw_type or "").strip().lower().replace("-", "_").replace(" ", "_")
    if key in ("blank", "blanks", "blank_inference", "cloze"):
        return "blank"
    if key in ("ordering", "order", "paragraph_ordering", "sentence_ordering"):
        return "ordering"
    if key in ("topic_sentence", "topic", "main_idea", "topic_identification", "main_sentence"):
        return "topic_sentence"
    return ""


def option_word_count(text):
    return len(re.findall(r"[A-Za-z0-9가-힣]+(?:['’-][A-Za-z0-9]+)*", str(text or "")))


FORBIDDEN_EXPLANATION_BOILERPLATE = (
    "앞 문장들이 전개한 논리적 흐름을 종합할 때",
    "나머지 선지들은 논리 방향을 반대로 뒤집거나",
    "나머지 선지들은 모두 오답",
    "필자의 태도를 왜곡하거나 지문 범위를 벗어난 오답입니다",
    "문맥상 가장 자연스럽게 핵심 주장을 완성하며",
    "단순 어휘가 아니라 지문의 핵심 논지를 마무리하는",
)


def extract_source_passage(payload, user_text=""):
    direct = str((payload or {}).get("passage") or "").strip()
    if direct:
        return direct
    text = str(user_text or "")
    match = re.search(r'지문:\s*"""\s*([\s\S]*?)\s*"""', text)
    if match:
        return match.group(1).strip()
    return ""


def normalize_quote_words(text):
    folded = str(text or "").lower().replace("’", "'").replace("‘", "'").replace("“", '"').replace("”", '"')
    return re.findall(r"[a-z0-9]+(?:'[a-z0-9]+)?", folded)


def quote_exists_in_passage(quote, source_passage):
    passage_words = normalize_quote_words(source_passage)
    if len(passage_words) < 6:
        return True
    raw_quote = str(quote or "").strip()
    if not raw_quote:
        return False
    segments = [seg.strip() for seg in re.split(r"\.{2,}|…|(?:\s*_{3,}\s*)", raw_quote) if seg.strip()]
    if not segments:
        return False
    passage_joined = " " + " ".join(passage_words) + " "
    checked_any = False
    for seg in segments:
        seg_words = normalize_quote_words(seg)
        if len(seg_words) < 2:
            continue
        checked_any = True
        seg_joined = " " + " ".join(seg_words) + " "
        if seg_joined not in passage_joined:
            return False
    if not checked_any:
        all_words = normalize_quote_words(raw_quote)
        if len(all_words) < 2:
            return False
        return (" " + " ".join(all_words) + " ") in passage_joined
    return True


def normalize_explanation_object(exp):
    if not isinstance(exp, dict):
        text = str(exp or "").strip()
        return {
            "passageClues": [],
            "stepByStepReasoning": [text] if text else [],
            "distractorAnalysis": [],
        }
    clues = []
    for c in exp.get("passageClues") if isinstance(exp.get("passageClues"), list) else []:
        if not isinstance(c, dict):
            continue
        quote = str(c.get("quote") or "").strip().strip('"').strip("'").strip("“”")
        translation = str(c.get("translation") or "").strip()
        analysis = str(c.get("analysis") or "").strip()
        if quote or translation or analysis:
            clues.append({"quote": quote, "translation": translation, "analysis": analysis})
    steps = [
        str(s or "").strip()
        for s in (exp.get("stepByStepReasoning") if isinstance(exp.get("stepByStepReasoning"), list) else [])
        if str(s or "").strip()
    ]
    distractors = []
    seen_nums = set()
    for d in exp.get("distractorAnalysis") if isinstance(exp.get("distractorAnalysis"), list) else []:
        if not isinstance(d, dict):
            continue
        try:
            num = int(d.get("choiceNumber"))
        except (TypeError, ValueError):
            continue
        if not (1 <= num <= 5) or num in seen_nums:
            continue
        seen_nums.add(num)
        distractors.append({
            "choiceNumber": num,
            "choiceTranslation": str(d.get("choiceTranslation") or "").strip(),
            "isCorrect": bool(d.get("isCorrect")),
            "verdictTag": str(d.get("verdictTag") or ("정답" if d.get("isCorrect") else "오답")).strip(),
            "reason": str(d.get("reason") or "").strip(),
        })
    distractors.sort(key=lambda item: item["choiceNumber"])
    return {
        "passageClues": clues,
        "stepByStepReasoning": steps,
        "distractorAnalysis": distractors,
    }


def validate_structured_explanation(q_type, exp, answer, source_passage=""):
    if not isinstance(exp, dict):
        raise AssertionError(f"{q_type}: explanation must be a structured object")
    clues = exp.get("passageClues")
    steps = exp.get("stepByStepReasoning")
    distractors = exp.get("distractorAnalysis")

    if not isinstance(clues, list) or not clues:
        raise AssertionError(f"{q_type}: explanation.passageClues must contain at least 1 verbatim clue")
    for idx, clue in enumerate(clues):
        quote = str(clue.get("quote") or "").strip()
        translation = str(clue.get("translation") or "").strip()
        analysis = str(clue.get("analysis") or "").strip()
        if len(normalize_quote_words(quote)) < 3:
            raise AssertionError(f"{q_type}: passageClues[{idx}].quote too short: {quote!r}")
        if source_passage and not quote_exists_in_passage(quote, source_passage):
            raise AssertionError(f"{q_type}: hallucinated quote not found in source passage: {quote!r}")
        if not re.search(r"[가-힣]", translation) or len(translation) < 6:
            raise AssertionError(f"{q_type}: passageClues[{idx}].translation insufficient")
        if not re.search(r"[가-힣]", analysis) or len(analysis) < 12:
            raise AssertionError(f"{q_type}: passageClues[{idx}].analysis insufficient")

    if not isinstance(steps, list) or len(steps) < 2:
        raise AssertionError(f"{q_type}: explanation.stepByStepReasoning must contain at least 2 steps")
    if sum(len(s) for s in steps) < 40 or any(not re.search(r"[가-힣]", s) or len(s) < 12 for s in steps):
        raise AssertionError(f"{q_type}: explanation.stepByStepReasoning is too short or non-Korean")

    if not isinstance(distractors, list) or len(distractors) != 5:
        raise AssertionError(f"{q_type}: explanation.distractorAnalysis must cover all 5 choices")
    nums = [d.get("choiceNumber") for d in distractors]
    if nums != [1, 2, 3, 4, 5]:
        raise AssertionError(f"{q_type}: distractorAnalysis choiceNumbers must be 1..5, got {nums}")
    correct_entries = [d for d in distractors if d.get("isCorrect")]
    if len(correct_entries) != 1 or correct_entries[0].get("choiceNumber") != answer:
        raise AssertionError(f"{q_type}: distractorAnalysis isCorrect mismatch with answer={answer}")
    for d in distractors:
        if not re.search(r"[가-힣]", str(d.get("choiceTranslation") or "")) or len(str(d.get("choiceTranslation") or "")) < 4:
            raise AssertionError(f"{q_type}: choice {d.get('choiceNumber')} missing Korean translation")
        if not re.search(r"[가-힣]", str(d.get("reason") or "")) or len(str(d.get("reason") or "")) < 15:
            raise AssertionError(f"{q_type}: choice {d.get('choiceNumber')} reason too short")

    combined_text = " ".join(
        [c.get("analysis", "") for c in clues]
        + steps
        + [d.get("reason", "") for d in distractors]
    )
    if len(combined_text) < 150:
        raise AssertionError(f"{q_type}: total explanation length too short ({len(combined_text)} chars)")
    for cliché in FORBIDDEN_EXPLANATION_BOILERPLATE:
        if cliché in combined_text:
            raise AssertionError(f"{q_type}: generic boilerplate phrase detected: {cliché!r}")


def normalize_transform_payload(text):
    raw = str(text or "").strip()
    if raw.startswith("```"):
        raw = re.sub(r"^```(?:json)?\s*", "", raw)
        raw = re.sub(r"\s*```$", "", raw)
    try:
        payload = json.loads(raw)
    except json.JSONDecodeError:
        return text
    if not isinstance(payload, dict):
        return text

    grade_code = normalize_grade_level(payload.get("gradeLevel") or payload.get("difficulty") or "G3")
    grade_label = str(payload.get("gradeLabel") or GRADE_CALIBRATION_PROFILES[grade_code]["label"]).strip()
    by_type = {}

    def register(item, fallback_type=""):
        if not isinstance(item, dict):
            return
        q_type = normalize_question_type(item.get("questionType") or item.get("type") or fallback_type)
        if not q_type or q_type in by_type:
            return
        normalized_item = dict(item)
        normalized_item["questionType"] = q_type
        normalized_item["explanation"] = normalize_explanation_object(item.get("explanation"))
        by_type[q_type] = normalized_item

    if isinstance(payload.get("questions"), list):
        for q_item in payload["questions"]:
            register(q_item)
    if isinstance(payload.get("blank"), dict):
        register(payload["blank"], "blank")
    if isinstance(payload.get("blanks"), list):
        for b_item in payload["blanks"]:
            register(b_item, "blank")
    if isinstance(payload.get("ordering"), dict):
        register(payload["ordering"], "ordering")
    elif isinstance(payload.get("ordering"), list):
        for o_item in payload["ordering"]:
            register(o_item, "ordering")
    if isinstance(payload.get("topic_sentence"), dict):
        register(payload["topic_sentence"], "topic_sentence")
    elif isinstance(payload.get("topicSentence"), dict):
        register(payload["topicSentence"], "topic_sentence")
    elif isinstance(payload.get("topic_sentences"), list):
        for t_item in payload["topic_sentences"]:
            register(t_item, "topic_sentence")

    ordered_questions = [by_type[t] for t in TRANSFORM_QUESTION_TYPES if t in by_type]
    if not ordered_questions:
        return text

    body = {
        "transcript": str(payload.get("transcript") or ""),
        "gradeLevel": grade_code,
        "gradeLabel": grade_label,
        "questions": ordered_questions,
        "blanks": [by_type["blank"]] if "blank" in by_type else [],
        "ordering": [by_type["ordering"]] if "ordering" in by_type else [],
        "topic_sentence": by_type.get("topic_sentence"),
    }
    return json.dumps(body, ensure_ascii=False)


def validate_transform_payload(payload, source_passage=""):
    questions = payload.get("questions")
    if not isinstance(questions, list) or len(questions) != 3:
        raise AssertionError(f"Expected 3 unique transform questions, got {len(questions) if isinstance(questions, list) else 'non-list'}")
    seen_types = []
    effective_passage = str(source_passage or "").strip()
    if not effective_passage:
        topic_q = payload.get("topic_sentence")
        if isinstance(topic_q, dict):
            effective_passage = str(topic_q.get("passage") or "").strip()
    for item in questions:
        if not isinstance(item, dict):
            raise AssertionError("Transform question item must be an object")
        q_type = normalize_question_type(item.get("questionType") or item.get("type"))
        if q_type not in TRANSFORM_QUESTION_TYPES:
            raise AssertionError(f"Unknown questionType: {q_type!r}")
        if q_type in seen_types:
            raise AssertionError(f"Duplicate questionType detected: {q_type!r}")
        seen_types.append(q_type)

        opts = item.get("options")
        ans = item.get("answer")
        if not isinstance(opts, list) or len(opts) != 5:
            raise AssertionError(f"{q_type}: options must contain exactly 5 items")
        cleaned_opts = [str(o or "").strip() for o in opts]
        if any(not o for o in cleaned_opts) or len({o.lower() for o in cleaned_opts}) < 5:
            raise AssertionError(f"{q_type}: options must be 5 distinct non-empty choices")
        if not isinstance(ans, int) or not (1 <= ans <= 5):
            raise AssertionError(f"{q_type}: answer must be integer 1..5, got {ans!r}")

        if q_type == "blank":
            passage = str(item.get("passage") or "").strip()
            if not re.search(r"_{3,}|\[blank\]", passage, re.I):
                raise AssertionError("blank: passage must contain a blank slot (________)")
            word_counts = [option_word_count(o) for o in cleaned_opts]
            answer_wc = word_counts[ans - 1]
            multi_word_opts = sum(1 for wc in word_counts if wc >= 2)
            if answer_wc < 2 or multi_word_opts < 4:
                raise AssertionError(f"blank: trivial single-word options rejected (word_counts={word_counts})")
        elif q_type == "ordering":
            if not str(item.get("intro") or "").strip():
                raise AssertionError("ordering: missing intro")
            sents = item.get("sentences")
            if not isinstance(sents, list) or len(sents) != 3:
                raise AssertionError("ordering: sentences must contain 3 blocks (A, B, C)")
            if any(not str((s.get("text") if isinstance(s, dict) else s) or "").strip() for s in sents):
                raise AssertionError("ordering: empty block in sentences")
        elif q_type == "topic_sentence":
            if sum(1 for o in cleaned_opts if option_word_count(o) >= 3) < 4:
                raise AssertionError("topic_sentence: options must be full topic statements/sentences")

        validate_structured_explanation(q_type, item.get("explanation"), ans, effective_passage)

    if set(seen_types) != set(TRANSFORM_QUESTION_TYPES):
        raise AssertionError(f"Missing required question types: got {seen_types}")


def response_is_complete(text, kind, source_passage=""):
    raw = str(text or "").strip()
    if not raw:
        return False
    if kind == "other":
        return True
    try:
        payload = json.loads(raw)
    except json.JSONDecodeError:
        return False
    if not isinstance(payload, dict):
        return False
    if kind == "summary":
        sentence = str(payload.get("summary") or payload.get("gist") or "").strip()
        return is_single_summary_sentence(sentence)
    if kind == "transform":
        try:
            validate_transform_payload(payload, source_passage=source_passage)
            return True
        except AssertionError as err:
            print("변형 문제 정합성 검증 실패:", err, flush=True)
            return False
    sentences = payload.get("sentences")
    if not isinstance(sentences, list) or not sentences:
        return False
    for item in sentences:
        if not isinstance(item, dict):
            return False
        eng = item.get("engChunks")
        kor = item.get("korChunks")
        full_kor = str(item.get("fullKor") or "").strip()
        try:
            assert_chunk_schema_consistency(eng, kor, full_kor)
        except AssertionError as err:
            print("스키마 정합성 검증 실패:", err, flush=True)
            return False
    if kind == "translate" and source_passage:
        try:
            assert_translate_passage_coverage(sentences, source_passage=source_passage)
        except AssertionError as err:
            print("직독직해 누락 검증 실패:", err, flush=True)
            return False
    return True


def prepare_model_text(text, kind):
    if kind == "summary":
        return force_single_summary(text)
    if kind == "translate":
        return validate_chunk_pairs(text)
    if kind == "transform":
        return normalize_transform_payload(text)
    return text


def gemini_with_retry(make_request, kind, source_passage=""):
    delay = 0.4
    last_status = 502
    last_error = "번역 응답 형식이 완전하지 않습니다."
    for attempt in range(4):
        try:
            data = call_gemini_with_backoff(make_request)
            text, tokens = read_gemini_payload(data)
            text = prepare_model_text(text, kind)
            if response_is_complete(text, kind, source_passage=source_passage):
                if attempt:
                    print("Gemini 재시도 성공", attempt + 1, flush=True)
                return {"text": text, "tokens": tokens}
            print("Gemini 응답 무결성 실패", attempt + 1, flush=True)
            last_error = "응답 형식이 완전하지 않습니다."
        except GeminiRequestError as error:
            last_status = error.status
            last_error = error.detail
            if error.status not in RETRY_STATUSES:
                return {"error": last_error, "status": error.status}
            print("Gemini 일시 오류", error.status, attempt + 1, flush=True)
        except Exception:
            last_status = 502
            last_error = "Gemini 서버에 연결하지 못했습니다."
            print("Gemini 연결 재시도", attempt + 1, flush=True)
        if attempt < 3:
            time.sleep(delay)
            delay *= 2
    return {"error": last_error, "status": last_status}


def is_single_summary_sentence(text):
    return bool(re.fullmatch(r"[^.!?\n。]+[.]", str(text or "").strip()))


def to_single_sentence(text):
    raw = re.sub(r"```+", " ", str(text or ""))
    pieces = []
    for line in re.split(r"[\r\n]+", raw):
        cleaned = re.sub(r"^\s*(?:[-*•∙·]|[0-9]+[.)]|[①-⑩])\s*", "", line).strip()
        if cleaned:
            pieces.append(cleaned)
    raw = re.sub(r"\s+", " ", " ".join(pieces)).strip(" \"'“”")
    if not raw:
        return ""
    match = re.match(r"^([^.]+)[.]", raw)
    sentence = match.group(1).strip() if match else re.split(r"[!?。]", raw, maxsplit=1)[0].strip()
    sentence = re.sub(r"\s+", " ", sentence).strip(" \"'“”")
    if not sentence or not re.fullmatch(r"[^.!?\n。]+", sentence):
        return ""
    sentence += "."
    return sentence if is_single_summary_sentence(sentence) else ""


def force_single_summary(text):
    raw = str(text or "").strip()
    fenced = raw.startswith("```")
    if fenced:
        raw = re.sub(r"^```(?:json)?\s*", "", raw)
        raw = re.sub(r"\s*```$", "", raw)
    try:
        payload = json.loads(raw)
    except json.JSONDecodeError:
        return text
    if not isinstance(payload, dict) or ("summary" not in payload and "gist" not in payload):
        return text
    sentence = to_single_sentence(payload.get("summary") or payload.get("gist") or "")
    if not sentence:
        sentence = to_single_sentence(payload.get("gist") or "")
    payload["summary"] = sentence
    payload["gist"] = sentence
    if isinstance(payload.get("main_idea_en"), str):
        english = to_single_sentence(payload.get("main_idea_en"))
        if english:
            payload["main_idea_en"] = english
    return json.dumps(payload, ensure_ascii=False)


def string_list(value):
    if not isinstance(value, list):
        return []
    return [str(part or "").strip() for part in value]


LEXICAL_POSTPROCESS_RULES = (
    (re.compile(r"\b안에\s+방문객"), "해외 유입 방문객"),
    (re.compile(r"\b안으로\s+방문객"), "해외 유입 방문객"),
    (re.compile(r"인바운드\s+방문객\s*수"), "해외 유입 방문객 수"),
    (re.compile(r"\b높은\s+프로필(?:의)?\b"), "주목도 높은"),
    (re.compile(r"\b고프로필(?:의)?\b"), "주목도 높은"),
    (re.compile(r"\b짝지어진\s+"), "맞물려 "),
    (re.compile(r"\b결합된\s+함께\b"), "맞물려"),
    (re.compile(r"(?:^|\s)&\s*"), " 및 "),
)


def postprocess_korean_chunk(eng_chunk, kor_chunk):
    text = str(kor_chunk or "").strip()
    if not text:
        return text
    text = re.sub(r"\s*//+\s*", " ", text)
    text = re.sub(r"\s+/\s+", " ", text)
    for pattern, replacement in LEXICAL_POSTPROCESS_RULES:
        text = pattern.sub(replacement, text)
    eng_low = str(eng_chunk or "").lower()
    if "inbound" in eng_low and ("안에" in text or "내부" in text):
        text = text.replace("안에", "해외 유입").replace("내부의", "해외 유입").replace("내부", "해외 유입")
    if "high-profile" in eng_low or "high profile" in eng_low:
        text = text.replace("높은 프로필", "주목도 높은").replace("높은 인지도", "주목도 높은")
    if "coupled with" in eng_low and ("연결된" in text or "짝지어진" in text):
        text = text.replace("연결된", "맞물려").replace("짝지어진", "맞물려")
    if "in order to" in eng_low and "순서" in text:
        text = re.sub(r"순서(?:에서|로|에)?", "", text).strip()
        if text and not text.endswith("위해"):
            text = (text + "기 위해") if text.endswith("하") else (text + " 위해")
    return re.sub(r"\s+", " ", text).strip()


def validate_chunk_pairs(text):
    raw = str(text or "").strip()
    fenced = raw.startswith("```")
    if fenced:
        raw = re.sub(r"^```(?:json)?\s*", "", raw)
        raw = re.sub(r"\s*```$", "", raw)
    try:
        payload = json.loads(raw)
    except json.JSONDecodeError:
        return text
    if not isinstance(payload, dict):
        return text
    sentences = payload.get("sentences")
    if not isinstance(sentences, list):
        if isinstance(payload.get("engChunks"), list) or isinstance(payload.get("korChunks"), list):
            sentences = [payload]
        else:
            return text
    normalized = []
    for item in sentences:
        if not isinstance(item, dict):
            continue
        eng = [clean_eng_chunk(part) for part in string_list(item.get("engChunks"))]
        if not eng:
            eng = [clean_eng_chunk(part) for part in string_list(item.get("chunks"))]
        kor = string_list(item.get("korChunks"))
        if not kor:
            kor = string_list(item.get("literal_chunks"))
        if not eng:
            continue
        kor = [
            postprocess_korean_chunk(eng[idx] if idx < len(eng) else "", k_part)
            for idx, k_part in enumerate(kor)
        ]
        full_kor = postprocess_korean_chunk(
            " ".join(eng),
            str(item.get("fullKor") or item.get("full_kor") or item.get("translation") or "").strip(),
        )
        if len(kor) != len(eng):
            print("청크 길이 불일치 (Length Assertion Failed):", len(eng), len(kor), flush=True)
        row = {"engChunks": eng, "korChunks": kor}
        if full_kor:
            row["fullKor"] = full_kor
        original = str(item.get("original") or "").strip()
        if original:
            row["original"] = original
        normalized.append(row)
    if not normalized:
        return text
    body = {"sentences": normalized}
    transcript = payload.get("transcript")
    if isinstance(transcript, str):
        body["transcript"] = transcript
    return json.dumps(body, ensure_ascii=False)


def main():
    parser = argparse.ArgumentParser(description="Folio 로컬 서버 및 Gemini API 헬스체크 도구")
    parser.add_argument("--ping", action="store_true", help=".env 키 로드 상태 및 Gemini 모델 엔드포인트 Ping 검증만 수행")
    parser.add_argument("--healthcheck", action="store_true", help="더미 샘플 문장으로 실제 Gemini API 추론 및 스키마 검증 수행")
    parser.add_argument("--model", type=str, default=None, help="테스트에 사용할 Gemini 모델 이름 (기본값: gemini-2.5-flash)")
    parser.add_argument("--sentence", type=str, default=None, help="테스트 추론에 사용할 영어 문장")
    args = parser.parse_args()

    validate_env_and_key()

    if args.ping:
        result = ping_gemini_api(model=args.model)
        print(json.dumps(result, ensure_ascii=False, indent=2), flush=True)
        raise SystemExit(0 if result.get("ok") else 1)

    if args.healthcheck:
        result = run_test_inference(sample_sentence=args.sentence, model=args.model)
        print(json.dumps(result, ensure_ascii=False, indent=2), flush=True)
        raise SystemExit(0 if result.get("ok") else 1)

    port = int(os.environ.get("PORT", "8000"))
    ThreadingHTTPServer.allow_reuse_address = True
    server = ThreadingHTTPServer(("127.0.0.1", port), FolioHandler)
    print(f"Folio http://127.0.0.1:{port} (Health-check: http://127.0.0.1:{port}/api/gemini/health)", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
