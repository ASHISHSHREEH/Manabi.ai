"""Write app/data/furigana.json: the hiragana shown above the hard kanji in questions.

Run after questions change in 01-mistake-bank/mistakes.csv, then READ THE DIFF: the
dictionary picks a wrong reading for some words, and `_fix` only corrects the ones seen so far.

    pip install sudachipy sudachidict_core
    python scripts/build_furigana.py

N5, N4 and N3 follow the official JLPT sample papers (問題例):
- vocabulary, grammar and listening: words with a kanji above the level below (N4: beyond N5)
- reading: words with a kanji above the level itself
  (the papers put it on every kanji in listening; the owner asked for hard kanji only)
N2: words with an N1 kanji only, in every section (owner's rule; the real paper prints fewer).
JFT-Basic: words with a kanji beyond N4, in every section. The published samples show no
furigana, they write hard words in hiragana instead; our questions keep the kanji.
Never on the word a kanji-reading or spelling question tests, on the kanji choices of a
spelling question, or on the N3 and N2 fill-in vocabulary choices.
"""

from __future__ import annotations

import csv
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CSV_PATH = ROOT / "01-mistake-bank" / "mistakes.csv"
OUT_PATH = ROOT / "03-backend" / "app" / "data" / "furigana.json"

KANJI = "一-龯々"

# There is no official kanji list per level. These are the commonly published lists, adjusted
# where the sample papers print a word without furigana (or with it) against the list.
N5_KANJI = set(
    "一七万三上下中九二五人今休会何元先入八六円出分前北十千午半南友口古右名四国土外多大天女子学安小少山川左年店後手新日時書月"
    "木本来東校母毎気水火父生男白百目社空立聞花行西見言話語読買足車週道金長間雨電食飲高魚"
)
N4_KANJI = set(
    "不世主乗事京仕代以低住体作使便借働兄光公写冬切別力勉動区医去台合同味品員問回図地堂場声売夏夕夜太好妹姉始字室家寒屋工市帰"
    "広度建引弟弱強待心思急悪意所持教文料方旅族早明映春昼暑暗曜有服朝村林森業楽歌止正歩死民池注洋洗海漢牛物特犬理産用田町画界"
    "病発県真着知短研私秋究答紙終習考者肉自色英茶菜薬親計試説貸質赤走起転軽近送通進運遠都重野銀門開院集青音頭題顔風飯館首駅験"
    "鳥黒"
)
N3_KANJI = set(
    "与両並丸久予争互亡交他付件任伝似位余例供価係信個倍倒候値偉側偶備優全共具内冊再冷処列初判利到制刺刻割加助努労効務勝勤包化"
    "卒単印危卵厚原参反収取受可号向君否吸吹告周呼命和商善喜器因困園在坂均型城域基報塩増士変夢夫失奥妻娘婚婦存季宅守完官定宝実"
    "客害容宿寄富寝察寺対専導局居届島差布希師席常平幸幾座庫庭式張当形役彼徒得御必忘忙念怒怖恐恥息悲情想愛感慣成戦戻才打払技投"
    "折抜抱押招指捕捨授掛探接換支放政敗散数整断易昔星昨晩普景晴暖暮曲更替最望期未末札机材束杯松果査根格案植極構様権横機欠次欲"
    "歯歳残段殺比毛氷求汗汚決油治泊法波泣泳津活浅浮浴消涙深混済減渡温港満準演点無然焼煙熱燃片犯状独猫玉王現球由申留番異疑疲痛"
    "登的皆盗直相眠石破確示礼祖神祭禁福科秒移程種積突窓笑等算箱節簡米精糸約紅細組経結絡給絵絶続緑線練罪置署美老耳職育背能腹舞"
    "船良若苦草荷落葉薄術街衣表裏要規覚観解記訪許認誤調談論講識警議豆負財貧責資賛越路身辞農辺込迎返述追退逃逆途速連遅遊過達違"
    "適選部郵配酒量鉄閉関防降限除険陽階際雑難雪雲震静非面靴頂順預額願類飛馬骨髪鳴齢"
)
# Everything below N1: today's common N2 lists plus levels 4 to 2 of the pre-2010 test.
N2_KANJI = set(
    "乱乳乾了介仏令仮仲伸伺依保修停健傾像億兆児党兵凍刊刷券則副劇勇募勢匹協占双叫召史司各含咲喫営団囲固圧坊埋塔塗境壁央姓"
    "委孫宇宙封将尊展層岩岸州巨巻帯帽幅干幼庁床底府康延律復志応快性恋恵患悩憎戸批承担拝拡拾挟捜掃掘採損操改故救敬旧昇暴曇"
    "条板枚枝枯柔柱栄械棒検標橋欧武歴殿毒永沈河沸況泉泥流液涼清測湖湯湾湿溶滴漁濃濯灯灰炭照燥爆版狭率珍環瓶甘畑畜略畳療皮"
    "皿省看砂硬磨祈祝税章童競竹符第筆筒管築籍粉粒純級紹綿総緒編績缶群羽翌耕肌肩肯胃胸脂脳腕腰膚臓臣舟航般芸荒菓著蒸蔵虫血"
    "袋被装補製複角触訓設評詞詰誌課諸谷豊象貝貨販貯費貿賃賞賢贈超跡踊軍軒軟較輪輸辛迷造郊針鈍鉱銅鋭録陸隅隻雇零革領頼香駐"
    "麦黄鼻"
)

UP_TO_N4 = N5_KANJI | N4_KANJI
UP_TO_N3 = UP_TO_N4 | N3_KANJI
UP_TO_N2 = UP_TO_N3 | N2_KANJI
LANGUAGE_EASY = {"N5": N5_KANJI, "N4": N5_KANJI, "N3": UP_TO_N4, "N2": UP_TO_N2, "JFT": UP_TO_N4}
READING_EASY = {"N5": N5_KANJI, "N4": UP_TO_N4, "N3": UP_TO_N3, "N2": UP_TO_N2, "JFT": UP_TO_N4}
# Easy kanji, but the N4 paper prints furigana because the reading is irregular.
IRREGULAR = {"N4": {"上手"}, "N3": {"次々"}}

FIXED_READINGS = {
    "日本": "にほん", "明日": "あした", "一回": "いっかい", "箱": "はこ", "私": "わたし",
    "何時": "なんじ", "今": "いま", "今日": "きょう", "店": "みせ", "言": "い", "辛": "から",
    "込": "こ", "重": "おも", "起": "お", "船便": "ふなびん", "温": "あたた", "鉢": "はち",
}


def _fix(before: str, run: str, after: str, reading: str) -> str:
    """Correct the readings the dictionary gets wrong, from the text around the kanji."""
    if run in FIXED_READINGS:
        return FIXED_READINGS[run]
    if run == "四" and after.startswith("人"):
        return "よ"
    if run == "一" and re.match("[本杯冊]|週間", after):
        return "いっ"
    if run == "杯" and before.endswith("一"):
        return "ぱい"
    if run == "本" and before.endswith("二"):
        return "ほん"
    if run == "中" and re.search("(一日|今日)$", before):
        return "じゅう"
    if run == "日" and (m := re.search(r"(\d+)$", before)):
        return "か" if m[1] in {*"23456789", "10", "14", "20", "24"} else "にち"
    if run == "月" and before.endswith("（"):
        return "げつ"
    if run == "火" and before.endswith("（"):
        return "か"
    if run == "階" and re.search("[3三]$", before):
        return "がい"
    if run == "分" and re.search("人$", before):
        return "ぶん"
    if run == "分" and re.search(r"[\d一二三四五六七八九十何]$", before):
        return "ふん" if before[-1] in "2579二五七九" else "ぷん"
    if run == "十" and after.startswith("分"):
        return "じゅっ"
    if run == "何":
        return "なに" if re.match("[をがかもに]|より", after) else "なん"
    if run == "入" and re.search("(会場|温泉)に$", before):
        return "はい"
    if run == "階" and before.endswith("上の"):
        return "かい"
    if run == "日" and after.startswith("・祝"):
        return "にち"
    if run == "祝" and before.endswith("日・"):
        return "しゅく"
    if run == "袋" and before.endswith("レジ"):
        return "ぶくろ"
    if run == "札" and before.endswith("番号"):
        return "ふだ"
    if run == "描" and not before.endswith("暮らしを"):
        return "か"
    if run == "空" and after.startswith("に"):
        return "から"
    if run == "外" and after.startswith("で"):
        return "そと"
    if run == "開":
        return "ひら" if after.startswith("かれ") else "あ"
    if run == "通" and re.search("(予定|予想|通常)$", before):
        return "どお"
    if run == "降" and after.startswith("りなが"):
        return "ふ"
    if run == "降" and after.startswith("りません"):
        return "お"
    return reading


def _hiragana(text: str) -> str:
    return "".join(chr(ord(c) - 96) if "ァ" <= c <= "ヶ" else c for c in text)


def _runs(surface: str, reading: str) -> list[tuple[str, str | None]]:
    """Split a word into kanji runs with their reading and kana without: 食べ方 -> 食|た べ 方|かた."""
    parts = re.findall(f"[{KANJI}]+|[^{KANJI}]+", surface)
    is_kanji = [bool(re.match(f"[{KANJI}]", p)) for p in parts]
    pattern = "".join("(.+?)" if k else re.escape(_hiragana(p).replace("・", "")) for p, k in zip(parts, is_kanji))
    match = re.fullmatch(pattern, reading)
    if not match:
        raise ValueError(f"cannot align {surface} with {reading}")
    readings = iter(match.groups())
    return [(p, next(readings) if k else None) for p, k in zip(parts, is_kanji)]


def _mark(tokenizer, text: str, needs_furigana, skip: list[tuple[int, int]]) -> str:
    out, pos = [], 0
    for line in re.split("(\n)", text):
        for token in tokenizer.tokenize(line):
            word = token.surface()
            if not re.search(f"[{KANJI}]", word):
                out.append(word)
                pos += len(word)
                continue
            show = needs_furigana(word) and not any(a <= pos < b for a, b in skip)
            if not show:
                out.append(word)
                pos += len(word)
                continue
            for part, reading in _runs(word, _hiragana(token.reading_form())):
                if reading:
                    reading = _fix(text[:pos], part, text[pos + len(part):], reading)
                    out.append(f"{{{part}|{reading}}}")
                else:
                    out.append(part)
                pos += len(part)
    # 一杯 is split into two words after a counter; print it as one.
    marked = re.sub(r"\{?一(?:\|いっ\})?\{杯\|ぱい\}", "{一杯|いっぱい}", "".join(out))
    if re.sub(r"\{([^|{}]+)\|[^{}]+\}", r"\1", marked) != text:
        raise ValueError(f"furigana changed the text: {text}")
    return marked


def _entry(tokenizer, row: dict[str, str]) -> dict:
    exam, section, prompt = row["exam"], row["section"], row["question"].strip()
    choices = [re.sub(r"^\d+\.\s*", "", c).strip() for c in row["choices"].split(" | ")]
    kind = m[1] if (m := re.search(r"\(([^()]*)\)\s*$", row["source"])) else ""

    if section == "reading" and kind != "Text Grammar":
        easy = READING_EASY[exam]
    else:
        easy = LANGUAGE_EASY[exam]

    def needs_furigana(word: str) -> bool:
        if word in IRREGULAR.get(exam, ()):
            return True
        return any(c not in easy for c in re.findall("[一-龯]", word))

    spelled = re.search("【(.+?)】", prompt)
    tests_spelling = kind in ("Kanji Reading", "Orthography") or (
        exam == "JFT" and section == "vocabulary" and spelled is not None
    )
    skip, tested = [], []
    if section == "listening":
        skip = [(0, re.search("[｜】]", prompt).start())]  # the 【N4 聴解 問題1 …】 label
    elif tests_spelling:
        skip = [spelled.span()]
        answer = re.sub(r"^\d+\.\s*", "", row["answer"])
        tested = re.findall(f"[{KANJI}]+", spelled[1]) or re.findall(f"[{KANJI}]+", answer)
    elif prompt.startswith("【用法】"):
        skip = [(0, 4)]

    plain_choices = tests_spelling or (
        exam in ("N3", "N2") and kind in ("Context", "Word Formation")
    )
    entry = {
        "prompt": _mark(tokenizer, prompt, needs_furigana, skip),
        "choices": choices
        if plain_choices
        else [_mark(tokenizer, c, needs_furigana, []) for c in choices],
    }
    if tested:
        entry["tested"] = tested
    return entry


def main() -> None:
    from sudachipy import dictionary

    tokenizer = dictionary.Dictionary().create()
    with CSV_PATH.open(encoding="utf-8-sig", newline="") as f:
        rows = [r for r in csv.DictReader(f) if r["exam"] in LANGUAGE_EASY]
    entries = {r["id"]: _entry(tokenizer, r) for r in rows}
    entries = {
        k: v
        for k, v in entries.items()
        if "tested" in v or any("{" in t for t in (v["prompt"], *v["choices"]))
    }
    lines = [f"{json.dumps(k)}: {json.dumps(v, ensure_ascii=False)}" for k, v in entries.items()]
    OUT_PATH.write_text("{\n" + ",\n".join(lines) + "\n}\n", encoding="utf-8")
    print(f"{len(entries)} questions written to {OUT_PATH}")


if __name__ == "__main__":
    main()
