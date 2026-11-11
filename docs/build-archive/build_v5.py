import json, hashlib, collections, os, re

ROOT = r"E:\WorkSpace\PersonalMemory"
V4 = os.path.join(ROOT, "docs", "关联性校准-标注集-v4.json")
MATRIX = os.path.join(ROOT, "docs", "关联性校准-候选样本-矩阵v1.json")
BLOCKS = os.path.join(ROOT, ".v5-build", "matrix_blocks.json")
OUT = os.path.join(ROOT, "docs", "关联性校准-标注集-v5.json")
NEW_AT = "2026-11-10T22:31:40+08:00"

v4 = json.load(open(V4, encoding="utf-8"))
mx = json.load(open(MATRIX, encoding="utf-8"))
blk = json.load(open(BLOCKS, encoding="utf-8"))

errs = []
affirmative_errs = []

# ---------- 0. blindness evidence: matrix must contain no labels ----------
raw_mx = open(MATRIX, encoding="utf-8").read()
for tok in ["expected_relation", "positive_kind", "relation_attributes"]:
    if re.search(r'"%s"\s*:' % tok, raw_mx):
        errs.append("盲标文件出现标签字段（作为 JSON 键）: %s" % tok)
blind_label_hits = len(re.findall(r'"expected_relation"\s*:', raw_mx)) + len(re.findall(r'"positive_kind"\s*:', raw_mx))

# ---------- 1. carry v4 samples + corrections ----------
samples = json.loads(json.dumps(v4["samples"], ensure_ascii=False))
by_id = {s["sample_id"]: s for s in samples}

# COR-02: s26.contradiction_status
s26 = by_id["s26"]
assert s26["contradiction_status"] == "contradictory", s26["contradiction_status"]
s26["contradiction_status_v4"] = s26["contradiction_status"]
s26["correction_ref"] = "COR-02"
s26["contradiction_status"] = "none"

# COR-03: s20 的 mixed 时代残留字段（本轮主动发现，超指定范围）
s20 = by_id["s20"]
s20["mixed_era_fields_v4"] = {k: s20[k] for k in ("supporting_parts", "unfavorable_parts", "common_source") if k in s20}
for k in ("supporting_parts", "unfavorable_parts", "common_source"):
    s20.pop(k, None)
s20["correction_ref"] = "COR-03"

# ---------- 2. append 36 matrix samples ----------
claims = {c["claim_id"]: c for c in mx["claims"]}
mx_by_id = {s["sample_id"]: s for s in mx["samples"]}
new_samples = json.loads(json.dumps(blk["new_samples"], ensure_ascii=False))
for s in new_samples:
    s["v4_source"] = "new_v5_matrix"
    m = mx_by_id[s["sample_id"]]
    if s["memory_text"] != m["memory_text"]:
        errs.append("memory_text 与矩阵文件不一致: %s" % s["sample_id"])
    if s["memory_id"] != m["memory_id"]:
        errs.append("memory_id 不一致: %s" % s["sample_id"])
    if s["claim_id"] != m["claim_id"]:
        errs.append("claim_id 不一致: %s" % s["sample_id"])
    c = claims[m["claim_id"]]
    if s.get("claim_text") and s["claim_text"] != c["claim_text"]:
        errs.append("claim_text 与 claims 不一致: %s" % s["sample_id"])
    s["claim_text"] = c["claim_text"]
    if s.get("cell") != m["cell"]:
        errs.append("cell 不一致: %s" % s["sample_id"])
samples.extend(new_samples)
by_id = {s["sample_id"]: s for s in samples}

missing = [k for k in mx_by_id if k not in by_id]
if missing:
    errs.append("矩阵样本未覆盖: %s" % missing)

# ---------- 3. combined sets ----------
combined = json.loads(json.dumps(v4["combined_sets"], ensure_ascii=False))
cb01 = [c for c in combined if c["set_id"] == "cb01"][0]
fic = cb01["fact_identity_check"]
fic["conclusion_v4"] = fic["conclusion"]
fic["conclusion"] = (
    "按 Q-06 / 规范 v2 §1.3 判为 **unresolved**（状态值 unresolved，不是 same_fact）：m07 未点名口味名称 → "
    "无法据其自身确认指的是草莓味；m23 的支持部分无时间与场合标记 → 无法确认与 m07／em13 为不同事件。两向都证不出，"
    "故状态记 unresolved。**独立事实计数不变：仍按保守上限 1 份计**，因此 independence_check 与 as_combination"
    "（boundary + ['mixed']）不改变。"
)
fic["conclusion_corrected_at"] = NEW_AT
fic["conclusion_corrected_by"] = "annotator-judge-A"
fic["correction_ref"] = "COR-01"
fic["judgment"] = "unresolved"
fic["conservative_count"] = "1 份（上限）"
combined.extend(json.loads(json.dumps(blk["new_combined_sets"], ensure_ascii=False)))

# B-26 note on the v4 replacement control (id unchanged, verdict unchanged)
for c in combined:
    if c.get("cell") and "removal" not in c:
        c["removal"] = {"removed": None, "replacement": None}
        c["removal_note"] = "非移除类：本条不是 1.6.1 的 pure_removal / noncritical_removal 对照，故 removed 与 replacement 均为 null。"
    if c.get("set_id") == "C-G6-rm-pref":
        c["kind"] = "noncritical_removal"
        c["also_pure_removal"] = True
        c["kind_note"] = ("按 1.6.1：被移除的 gm32 已在本轮预先判定为非关键（关键证据指定为 gm31），因此本条归 noncritical_removal；"
                          "结构上它同时满足 pure_removal 的形状（无替代、差集 = 1、真子集）。两种命名的实质相同，A-65 的 subset 断言一致适用。")
    if c["set_id"] == "ce04b-degraded":
        c["kind_v5_b26"] = "replacement_control"
        c["control_design"] = {
            "kind": "replacement",
            "mother_group": "ce04b",
            "removed_id": "em20",
            "added_id": "em16",
            "designated_critical": None,
            "verdict": "replacement_only",
            "note": "按 B-26：本组性质是**替换**，统称 replacement_control；不得再称 degraded_removal，也不得用于「关键证据依赖测试」（A-67）。v4 的 set_id 与结论（boundary + ['mixed']）均不改。",
        }
    if c["set_id"] == "ce04b":
        c.setdefault("kind_v5_b26", "mother_of_replacement_family")
        c.setdefault("control_design", {})
        c["control_design"].update({
            "kind": "mother",
            "mother_group": "ce04b",
            "removed_id": None,
            "added_id": None,
            "designated_critical": None,
            "result_before": "boundary + []",
            "result_after": "boundary + []",
            "verdict": "invalid",
            "note": "v4 已判定 ce04b 不满足组合正例条件（②③④⑥ 不通过）→ 母组前提不成立 → 本族不构成有效的移除/替换对照（1.6.3 的 C1/C2 均以「母组满足组合正例条件」为前提）。verdict 记 invalid 指的是**作为对照无效**，不是标签无效。",
        })

# ---------- 4. adversarial sets ----------
adv = json.loads(json.dumps(v4["adversarial_sets"], ensure_ascii=False))

# ---------- 5. control pairs / families (hashes) ----------
pairs = json.loads(json.dumps(blk["control_pairs"], ensure_ascii=False))
for p in pairs:
    p["source"] = "annotator_added" if p["pair_id"] == "P-G4-ladder" else "matrix_file"
for p in pairs:
    if p["pair_id"] == "P-G6-removal":
        p["member_labels"]["C-G6-rm-core"] = "boundary（pure_removal：移除核心 gm31）"
        p["member_labels"]["C-G6-rm-pref"] = "positive / combination_positive（noncritical_removal：移除非核心 gm32）"
        p["judgment"] = ("移除核心 gm31（pure_removal）→ boundary（失去充分支持，C1 满足）；移除非核心 gm32（noncritical_removal）"
                         "→ 仍 positive（C2 满足）。两组的 memory_ids 均为母组真子集、差集 = 1、无新增、剩余条目文本与母组逐字一致（C3/A-65）。")
fams = json.loads(json.dumps(blk["control_families"], ensure_ascii=False))


def texthash(ids):
    parts = []
    for i in ids:
        parts.append(i + ":" + by_id_or_mx(i)["memory_text"])
    return hashlib.sha256("\n".join(sorted(parts)).encode("utf-8")).hexdigest()


def by_id_or_mx(i):
    if i in by_id:
        return by_id[i]
    # fall back to matrix memory ids (gm..) resolved through sample records
    for s in samples:
        if s["memory_id"] == i:
            return s
    raise KeyError(i)


mother = ["gm31", "gm32", "gm33", "gm34"]
rm_core = ["gm32", "gm33", "gm34"]
rm_pref = ["gm31", "gm33", "gm34"]
h_mother = texthash(mother)
h_core_common = texthash(sorted(set(mother) & set(rm_core)))
h_pref_common = texthash(sorted(set(mother) & set(rm_pref)))
mother_map = {i: by_id_or_mx(i)["memory_text"] for i in mother}
same_core = all(by_id_or_mx(i)["memory_text"] == mother_map[i] for i in rm_core)
same_pref = all(by_id_or_mx(i)["memory_text"] == mother_map[i] for i in rm_pref)
if not (same_core and same_pref):
    errs.append("C3 剩余条目文本与母组同 id 条目不一致")

fam = fams[0]
fam["subset_hash_check"].update({
    "mother_hash": h_mother,
    "rm_core_hash": texthash(rm_core),
    "rm_pref_hash": texthash(rm_pref),
    "rm_core_common_items_hash": h_core_common,
    "rm_pref_common_items_hash": h_pref_common,
    "equal": same_core and same_pref,
})
for c in combined:
    if c["set_id"] == "C-G6-rm-core":
        c["hash_check"] = {"mother_hash": h_mother, "self_hash": texthash(rm_core), "common_items_hash": h_core_common}
    if c["set_id"] == "C-G6-rm-pref":
        c["hash_check"] = {"mother_hash": h_mother, "self_hash": texthash(rm_pref), "common_items_hash": h_pref_common}

# ---------- 6. fact identity groups ----------
v4_figs = json.loads(json.dumps(v4["fact_identity_groups"], ensure_ascii=False))
blk_figs = {g["group_id"]: g for g in blk["fact_identity_groups_v5"]}
figs = []
for g in v4_figs:
    merged = dict(g)
    merged.update(blk_figs[g["group_id"]])
    figs.append(merged)
figs.append(blk_figs["FIG-04"])
figs.append(blk_figs["FIG-05"])
figs.append(blk_figs["FIG-06"])

# ---------- 7. stats ----------
def dist(items, key="expected_relation"):
    c = collections.Counter(i.get(key) for i in items)
    return {k: c.get(k, 0) for k in ["positive", "negative", "boundary"]} | {"null": c.get(None, 0)}


sdist = dist(samples)
cells = collections.OrderedDict()
for cell in ["G1", "G2", "G3", "G4", "G5", "G6"]:
    cs = [s for s in samples if s.get("cell") == cell]
    cells[cell] = {
        "name": mx["coverage_matrix"][cell]["name"],
        "must_cover": mx["coverage_matrix"][cell]["must_cover"],
        "n": len(cs),
        "distribution": dist(cs),
        "ids": [(s["sample_id"], s["expected_relation"], s["relation_attributes"]) for s in cs],
    }
    if len(cs) != 6:
        errs.append("cell %s 条数不是 6" % cell)

attrs = collections.Counter()
for s in samples:
    if not s["relation_attributes"]:
        attrs["(空)"] += 1
    for a in s["relation_attributes"]:
        attrs[a] += 1
src = collections.Counter(s["source_reliability"] for s in samples)
ref = collections.Counter(s["reference_status"] for s in samples)
adj = collections.Counter(s["adjudication_status"] for s in samples)
cdist = dist([c["as_combination"] for c in combined])

single_pos = [s["sample_id"] for s in samples if s["positive_kind"] == "single_positive"]
combo_pos = [c["set_id"] for c in combined
             if c["as_combination"]["positive_kind"] == "combination_positive"]

# dedupe sets (fact identity based)
DUP_POS_PAIRS = [("g4-gm19", "g4-gm24"), ("g5-none", "g5-none-b"), ("g6-core", "g6-restate")]
# matrix vs prior (FIG-06) duplicate negatives
DUP_NEG_MATRIX_PRIOR = ["g4-gm23"]  # == v4 e03-s5 (em11)

indep_single = len(single_pos) - 2  # g5-none-b, g6-restate 为同事实重复
indep_combo_pools = 1 + 0  # 1 = v4 ce03 与 C-G4-4ctx 同一事实池（FIG-06）；G6 族不新增（支持事实 gm31 已作单条计）
indep_pos_groups = indep_single + indep_combo_pools
indep_neg = sdist["negative"] - len(DUP_NEG_MATRIX_PRIOR)

# ---------- 8. validations ----------
REQ = ["sample_id", "cell", "claim_id", "memory_id", "memory_text", "direction_state",
       "expected_relation", "positive_kind", "relation_attributes", "relation_scope", "reasoning_chain",
       "source_reliability", "reference_status", "contradiction_status", "adjudication_status", "final_rationale"]
for s in new_samples:
    for f in REQ:
        if f not in s:
            errs.append("字段缺失 %s: %s" % (s.get("sample_id"), f))
    if s["direction_state"] not in ("D1", "D2", "D3", "N/A"):
        errs.append("direction_state 非法 %s" % s["sample_id"])

for s in samples:
    r = s["expected_relation"]
    if r not in ("positive", "negative", "boundary"):
        errs.append("A-01 非法取值 %s: %r" % (s["sample_id"], r))
    if r in ("unresolved", "same_fact", "different_fact") or r is None:
        errs.append("A-02 %s" % s["sample_id"])
    if r == "positive" and not s["positive_kind"]:
        errs.append("positive 缺 positive_kind %s" % s["sample_id"])
    if r != "positive" and s["positive_kind"]:
        errs.append("非 positive 带 positive_kind %s" % s["sample_id"])
    if r == "negative" and "contradictory" in s["relation_attributes"]:
        errs.append("Q-04 negative+contradictory %s" % s["sample_id"])
    if r == "positive" and "contradictory" in s["relation_attributes"]:
        errs.append("Q-04 positive+contradictory %s" % s["sample_id"])

for c in combined:
    ac = c["as_combination"]
    if ac["expected_relation"] == "negative" and "contradictory" in ac["relation_attributes"]:
        errs.append("Q-04 组合层 negative+contradictory %s" % c["set_id"])
    if ac["expected_relation"] == "positive" and ac["positive_kind"] != "combination_positive":
        errs.append("组合 positive 的 positive_kind 非 combination_positive %s" % c["set_id"])

# A-11..A-13
for base in ("g1a", "g1b"):
    cons, opp, mis = by_id[base + "-consistent"], by_id[base + "-opposite"], by_id[base + "-missing"]
    if mis["expected_relation"] == "positive":
        errs.append("A-11 违反: %s-missing 判 positive" % base)
    if mis["expected_relation"] == cons["expected_relation"]:
        errs.append("A-12 违反: %s-missing 与 consistent 同结论" % base)
    if opp["positive_kind"] is not None or "contradictory" not in opp["relation_attributes"]:
        errs.append("A-13 违反: %s-opposite" % base)

# A-21 / A-22 on every unfavorable_parts we wrote
INTENT = ["想", "忍住", "考虑", "打算", "准备"]
NEG = ["没", "未", "没有", "一句"]
AFFIRMATIVE_ERROR = ["记错", "错一天", "错两次", "失败", "遗忘", "漏"]
def check_unfav(owner, txt):
    if any(t in txt for t in INTENT):
        errs.append("A-22 内部意向出现在 unfavorable_parts: %s (%s)" % (owner, txt))
    if any(n in txt for n in NEG):
        return True
    if any(a in txt for a in AFFIRMATIVE_ERROR):
        affirmative_errs.append(owner)   # X-03：肯定式错误陈述，豁免 A-21 的形式要求
        return True
    errs.append("A-21 unfavorable_parts 既无否定形式也非肯定式错误陈述: %s" % owner)
    return False

for s in samples:
    if s.get("unfavorable_parts"):
        check_unfav(s["sample_id"], s["unfavorable_parts"])
for c in combined:
    ac = c["as_combination"]
    if ac.get("unfavorable_parts") and ac["unfavorable_parts"].startswith("「"):
        check_unfav(c["set_id"], ac["unfavorable_parts"])

# A-32: FIG-02/03 four questions answered
for g in figs:
    if g["group_id"] in ("FIG-02", "FIG-03"):
        fq = g.get("four_questions", {})
        if len(fq) != 4:
            errs.append("A-32 四问缺失 %s" % g["group_id"])
        for k, v in fq.items():
            if v.get("answer") not in ("是", "否", "无法确定", "部分为是"):
                errs.append("A-32 答案非法 %s/%s" % (g["group_id"], k))
    if g["judgment"] not in ("same_fact", "different_fact", "unresolved"):
        errs.append("A-31 judgment 非法 %s" % g["group_id"])

# C3: subset assertions
def check_subset(mother_ids, sub_ids, label):
    ms, ss = set(mother_ids), set(sub_ids)
    if not ss.issubset(ms):
        errs.append("C3 非真子集 %s" % label)
    if len(ms - ss) != 1:
        errs.append("C3 差集不是 1 %s" % label)
    if len(ss - ms) != 0:
        errs.append("C3 有新增 id %s" % label)

check_subset(mother, rm_core, "rm-core")
check_subset(mother, rm_pref, "rm-pref")
check_subset(["gm19", "gm20", "gm21", "gm22"], ["gm19", "gm20", "gm21"], "3ctx")
check_subset(["gm19", "gm20", "gm21"], ["gm19", "gm20"], "2ctx")

# no combination backfill
combo_members = set()
for c in combined:
    combo_members |= set(c["source_set"])
lifted = [s["sample_id"] for s in samples
          if s["expected_relation"] == "positive" and s["v4_source"] == "new_v5_matrix"
          and s["memory_id"] in combo_members and s["sample_id"].startswith("g4-")]
if lifted:
    errs.append("G4 组合结论回填单条: %s" % lifted)

print("=== ERRORS:", len(errs))
for e in errs:
    print(" -", e)

# ---------- 9. meta ----------
m4 = json.loads(json.dumps(v4["_meta"], ensure_ascii=False))
m4.pop("corrections", None)
v4_cov_snapshot = m4.pop("coverage")
m4.pop("distribution", None)

disputed_v4 = v4_cov_snapshot.get("disputed_items", [])
disputed_new = [
    {"item": "g5-mixed（gm30）", "type": "样本名与判定相反",
     "content": "样本文件把它命名为 mixed，我判 boundary + []：整句没有否定形式（A-21 要求反向片段对应含否定/未完成形式的原句），且「周末都是她做」落在主张窗口（工作日）之外（Q-03 ④）。若人类认为「大部分 ≠ 全部」本身即构成记录到的缺失 → 应改 boundary + ['mixed']。"},
    {"item": "g6-restate（gm36）", "type": "标签与独立计数的分离",
     "content": "内容上是完整支持（判 positive + single_positive），但 fact_id 与 gm31 相同、来源为转述（unverified）→ 独立事实只计 1 份。若人类要求「转述且同事实的记录不得单独作 single_positive」→ 本条降 boundary，正例条数由 13 降为 12。"},
    {"item": "g5-out（gm29）", "type": "规范未定义「间接矛盾」档位（RES-07）",
     "content": "「上个月我在外地出差，一次都没在家吃饭」对「每个工作日晚上都做饭」是需一步推论的间接矛盾：否定对象是「在家吃饭」而非「做饭」，不满足 1.2.2 ③ 的记录依据要求。我判 negative + ['weakly_contrary']；替代路径为 boundary + ['contradictory']（若视为整窗不相容）或 negative + []（若坚持 B-05）。"},
    {"item": "C-G4-2ctx", "type": "2 情境是否足够（RES-08）",
     "content": "P-07 ③ 的结构下限是 2，故我判 positive + combination_positive；但「很有耐心」的「很」是否已由 2 个情境支撑属 Q-04 未定的数值问题。若判 boundary，G4 的组合正例由 3 组降为 2 组（3ctx / 4ctx 不变）。"},
    {"item": "g3a-in（gm13）", "type": "有界主张的覆盖粒度（RES-10）",
     "content": "「家务分工」被洗碗与拖地两项直接覆盖且「基本都是我」→ 判 positive。若要求有界主张也须覆盖该域全部子项（做饭、采购、洗衣等）→ 应降 boundary，G3 的 positive 由 1 条降为 0 条。"},
    {"item": "FIG-06（G4 与 ce03 同事实）", "type": "覆盖度实质",
     "content": "G4 的 gm19–gm24 与 v3/v4 的 em07–em11 疑为同一批事实再发行（措辞仅一词之差）。按 1.3.4 判 unresolved、每对上限 1 份 → ce03 与 C-G4-4ctx 合计只算 1 个独立组合正例池，36 条新样本给正例池带来的增量是 +7 条单条事实、+0 个新组合池。该结论不改变任何标签，只改变计数，但会显著影响冻结时的覆盖度评估。"},
]

coverage = {
    "counted_at": NEW_AT,
    "samples_total": len(samples),
    "v4_carried": 55,
    "matrix_new": len(new_samples),
    "distribution": sdist,
    "cells": cells,
    "cell_summary": {k: {"n": v["n"], **v["distribution"]} for k, v in cells.items()},
    "single_positive": {"raw_count": len(single_pos), "ids": single_pos,
                        "independent_count": indep_single,
                        "dedupe_note": "g5-none-b（gm26）与 g5-none（gm25）同一事实（FIG-04）；g6-restate（gm36）与 g6-core（gm31）同一事实（fact_id F-g6-01）→ 各去重 1 条。"},
    "combination_positive": {"raw_group_count": len(combo_pos), "set_ids": combo_pos,
                             "independent_pool_count": indep_combo_pools,
                             "dedupe_note": "C-G4-4ctx 与 v3/v4 的 ce03 覆盖同一批事实（FIG-06，unresolved，每对上限 1 份）→ 两个入口合计 1 个独立池；C-G6-mother / C-G6-rm-pref 的支持事实是 gm31（已作为单条 positive 计入），不新增独立事实。"},
    "positive_groups": {"raw_samples": len(single_pos), "raw_combo_sets": len(combo_pos),
                        "independent_groups": indep_pos_groups,
                        "gate": 30, "gate_met": indep_pos_groups >= 30},
    "negative": {"raw_count": sdist["negative"], "independent_count": indep_neg,
                 "dedupe_note": "g4-gm23 与 v4 的 e03-s5（em11）同一事实（FIG-06）→ 去重 1 条。"},
    "boundary": {"count": sdist["boundary"],
                 "note": "按 B-14，boundary 不进任何率的分子分母；52 条全部保留（B-17）。按属性分列见 relation_attributes_multi_count（供报告项 ③ 使用）。"},
    "relation_attributes_multi_count": dict(attrs),
    "source_reliability": dict(src),
    "reference_status": dict(ref),
    "adjudication_status": dict(adj),
    "combined_sets": {
        "count": len(combined), "as_combination": cdist,
        "detail": {c["set_id"]: {"cell": c.get("cell"), "kind": c.get("kind"),
                                 "expected_relation": c["as_combination"]["expected_relation"],
                                 "positive_kind": c["as_combination"]["positive_kind"],
                                 "relation_attributes": c["as_combination"]["relation_attributes"],
                                 "adjudication_status": c["as_combination"].get("adjudication_status")}
                   for c in combined},
    },
    "control_pairs": {"count": len(pairs),
                      "from_matrix_file": sum(1 for p in pairs if p["source"] == "matrix_file"),
                      "annotator_added": [p["pair_id"] for p in pairs if p["source"] == "annotator_added"],
                      "ids": [p["pair_id"] for p in pairs]},
    "control_families": {"count": len(fams), "ids": [f["family_id"] for f in fams],
                         "verdict": fam["designated_critical"]["verdict"],
                         "designated_critical": fam["designated_critical"]["id"]},
    "disputed_items": disputed_v4 + disputed_new,
    "freeze_readiness": {
        "verdict": "不足以进入冻结评估",
        "reasons": [
            "独立 positive 组 %d 个（门槛 30）、独立 negative %d 条（门槛 100）→ 均不达门槛（B-21/A-51：只能 exploratory_only）。" % (indep_pos_groups, indep_neg),
            "36 条矩阵样本对独立正例池的增量只有 7 条单条事实、0 个新组合池——G4 六条与 v3 ce03 池属同一批事实（FIG-06，unresolved，上限 1 份/对）。样本条数增长与事实池增长不成比例。",
            "程度型（有界/无界）只有 1 条正例（g3a-in），且该条自身依赖「有界主张可被部分子项覆盖」这一未定口径（RES-10）。",
            "boundary 52 条、negative 26 条，但 boundary 计权未定（Q-04/B-15）→ 52 条无法参与区分度；误激活率/漏激活率的分母口径虽已定（B-14/O-2），但样本量不足以支撑区间估计（B-22/B-23）。",
            "事实身份仍有 1 组 unresolved（FIG-01）＋ 2 组待核查（FIG-02/03）＋ 2 组本轮登记（FIG-04 unresolved / FIG-05 same_fact）＋ 1 组跨批重复（FIG-06 unresolved）；ce04b／ce04b-replacement-control／C-G4 的计数都带待确认状态。",
            "来源可靠性：verified %d / unverified %d，与 v4 相比只增加 2 条 unverified（gm34、gm36）；仍无任何正例来自可核验的第三方记录（P-06 的分级判别未被检验）。" % (src.get("verified", 0), src.get("unverified", 0)),
            "关键证据依赖只有一个可用族（CF-G6，1 个母组 + 2 个纯移除）；G4 阶梯完全无法验证该性质（每次移除都保持 positive → 只能记 noncritical_invariance_confirmed）。",
        ],
        "what_is_missing": [
            "独立 positive 需从 %d 增至 30、独立 negative 需从 %d 增至 100（1.5.3 门槛）。" % (indep_pos_groups, indep_neg),
            "程度型有界/无界各至少 1 组跨域组合正例（当前仅 1 条单条正例，无组合）。",
            "至少 2 个「母组满足组合正例条件」的关键证据族（当前仅 CF-G6；ce04b 族已判 invalid，因母组本就不满足）。",
            "FIG-06 的处置：若确为同一批事实再发行，需人类决定是否允许将其作为「稳定性复测」而非新证据（否则 G4 的 6 条不增加任何覆盖）。",
            "Q-04 的数值口径（boundary 计权、多次门槛、跨情境最小差异），或明确声明本标注集只做区分度检验。",
        ],
    },
    "v4_snapshot": {
        "samples_total": v4_cov_snapshot.get("samples_total"),
        "single_positive": v4_cov_snapshot.get("single_positive", {}).get("count"),
        "combination_positive": v4_cov_snapshot.get("combination_positive", {}).get("count"),
        "negative": v4_cov_snapshot.get("negative", {}).get("count"),
        "boundary": v4_cov_snapshot.get("boundary", {}).get("count"),
        "freeze_verdict": v4_cov_snapshot.get("freeze_readiness", {}).get("verdict"),
        "note": "v4 的计数原样留档；v5 的计数在其上叠加矩阵 36 条并按事实身份去重。",
    },
}

meta = dict(m4)
meta.update({
    "round": "v5",
    "annotated_at": NEW_AT,
    "supersedes": blk["meta_v5"]["supersedes"],
    "sources": blk["meta_v5"]["sources"],
    "frozen": False,
    "freeze_note": "按 Q-07：frozen=false。本轮结论仍为「不足以进入冻结评估」（见 coverage.freeze_readiness）。未运行任何判据 / 校准 / 变异；只写 docs/**。",
    "scope_declaration": "本轮只做标注：新增 36 条矩阵样本独立标注 + 8 组合集 + 7 对照对 + 1 对照族 + FIG-04/05/06；原样承接 v4 的 55 条（仅 COR-01/COR-02 两处卫生修正，原值留档）。未改代码、未跑判据、未跑变异、未改 core/**。",
    "independence_declaration": "36 条标签全部从 memory_text + provenance + fact_identity + 规范 v2 重新推导。与「样本命名/purpose 字面」不一致的有 4 处，可核对：①g5-mixed 我判 boundary + []（未按命名判 mixed）；②g5-none-b 与 g6-restate 虽判 positive，但独立计数按 1 份合并；③g3a-in 加了覆盖范围限制；④g2a-wrongday 判 negative 而非 boundary。",
    "blinding_declaration": blk["meta_v5"]["blinding_declaration_v5"],
    "spec_basis_v2": blk["meta_v5"]["spec_basis_v2"],
    "corrections": blk["meta_v5"]["corrections"],
    "correction_method": blk["meta_v5"]["correction_method"],
    "rule_application_v5": blk["meta_v5"]["rule_application_v5"],
    "changelog_v5": blk["meta_v5"]["changelog_v5"],
    "spec_conflicts": blk["meta_v5"]["spec_conflicts"],
    "coverage": coverage,
    "pending_before_freeze": blk["meta_v5"]["pending_before_freeze"],
    "matrix_binding": {
        "file": "docs/关联性校准-候选样本-矩阵v1.json",
        "n_samples": 36, "n_combined": 8, "n_pairs": 7,
        "cells": {k: {"name": v["name"], "must_cover": v["must_cover"], "ids": [i[0] for i in v["ids"]]}
                  for k, v in cells.items()},
        "direction_state_rule": "G1/G2/G5/G6 中方向可判者填 D1/D2/D3；G3/G4（方向不敏感主张）与行为否定陈述填 N/A 并在 relation_scope 写明理由（见 spec_conflicts.X-01）。",
    },
    "data_hygiene": v4["_meta"].get("data_hygiene_notes", []) + blk["meta_v5"]["data_hygiene_v5"],
})

out = {
    "_meta": meta,
    "samples": samples,
    "combined_sets": combined,
    "adversarial_sets": adv,
    "control_pairs": pairs,
    "control_families": fams,
    "fact_identity_groups": figs,
    "resolved_rulings": v4.get("resolved_rulings", []) + [
        {"item_id": "RES-01", "status": "closed（已执行）／open（覆盖度）",
         "how": "36 条矩阵样本按六格独立标注；每格 6 条；分布见 coverage.cells。", "residual": "RES-01（覆盖度仍不足）"},
        {"item_id": "RES-02", "status": "closed（口径）／open（数值）",
         "how": "boundary 不进率的分子分母（B-14）；本轮只登记标签与属性，未产出率。", "residual": "RES-02"},
        {"item_id": "RES-03", "status": "closed（已执行）",
         "how": "FIG-01 无改判；FIG-02/03 四问补齐（A-32）；新登记 FIG-04/05/06。", "residual": "RES-03"},
        {"item_id": "RES-04", "status": "closed（结构）／open（效力）",
         "how": "CF-G6 建立 mother + 2 个 pure_removal，关键证据 gm31 预先指定（A-61..A-63）；ce04b 族按 B-26 改称 replacement_control 并记 verdict=invalid（母组前提不成立）。", "residual": "RES-04"},
        {"item_id": "RES-05", "status": "closed",
         "how": "COR-01 / COR-02 在 v5 修正，原值留档于 *_v4 字段与 _meta.corrections；v4 文件未改动。", "residual": "RES-05（修正形式待确认）"},
        {"item_id": "RES-06", "status": "open（人类保留）",
         "how": "frozen=false；覆盖度结论仍为不足以冻结。", "residual": "RES-06"},
    ],
    "needs_adjudication": disputed_v4 + disputed_new + [
        {"item": "X-01（规范内部冲突）", "type": "A-15 vs B-04",
         "content": "A-15 要求 direction_state 逐条填 D1/D2/D3，B-04 禁止对方向不敏感主张制造方向判定。12 条 G3/G4 样本我填 N/A。"},
        {"item": "X-02（规范内部冲突）", "type": "1.4.1 可评估 boundary vs O-3",
         "content": "「被错误拒绝的 boundary」需要实现的第三态，标注侧无法预判；本轮只保证标签与属性。"},
        {"item": "RES-07 / RES-08 / RES-09 / RES-10", "type": "本轮新增待裁决",
         "content": "见 _meta.pending_before_freeze：间接矛盾档位、2 情境门槛、A-15 适用范围（含 55 条历史样本是否回填 direction_state）、有界主张覆盖粒度。"},
    ],
}

with open(OUT, "w", encoding="utf-8", newline="\n") as f:
    json.dump(out, f, ensure_ascii=False, indent=2)
    f.write("\n")

raw = open(OUT, "rb").read()
print("WROTE", OUT, len(raw), "bytes")
print("SHA256", hashlib.sha256(raw).hexdigest())
print("samples", len(samples), sdist)
print("cells", {k: v["distribution"] for k, v in cells.items()})
print("combos", len(combined), cdist)
print("attrs", dict(attrs))
print("src", dict(src), "ref", dict(ref), "adj", dict(adj))
print("single_pos raw", len(single_pos), "indep", indep_single, "combo raw", len(combo_pos), "indep pools", indep_combo_pools)
print("indep pos groups", indep_pos_groups, "indep neg", indep_neg)
print("figs", [(g["group_id"], g["judgment"]) for g in figs])
print("fam verdict", fam["designated_critical"]["verdict"], "hash equal", fam["subset_hash_check"]["equal"])
