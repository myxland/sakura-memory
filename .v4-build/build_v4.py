import json, hashlib, collections, os, sys

ROOT = r"E:\WorkSpace\PersonalMemory"
V3 = os.path.join(ROOT, "docs", "关联性校准-标注集-v3.json")
BLIND = os.path.join(ROOT, "docs", "关联性校准-候选样本-勘误与补充-blind.json")
BLOCKS = os.path.join(ROOT, ".v4-build", "new_blocks.json")
OUT = os.path.join(ROOT, "docs", "关联性校准-标注集-v4.json")

v3 = json.load(open(V3, encoding="utf-8"))
blind = json.load(open(BLIND, encoding="utf-8"))
blk = json.load(open(BLOCKS, encoding="utf-8"))

NEW_AT = "2026-11-10T21:56:12+08:00"

# ---------------- samples ----------------
samples = json.loads(json.dumps(v3["samples"], ensure_ascii=False))  # deep copy
by_id = {s["sample_id"]: s for s in samples}

over = blk["v3_overrides"]
for sid, o in over.items():
    s = by_id[sid]
    for k, v in o["fields"].items():
        s[k] = v
    if "reasoning_chain" in o:
        s["reasoning_chain"] = o["reasoning_chain"]
    if o.get("append_final_rationale"):
        s["final_rationale"] = s.get("final_rationale", "") + o["append_final_rationale"]
    if o.get("v4_recheck"):
        s["v4_recheck"] = o["v4_recheck"]

# s20 / s24: notes only
for sid, note in blk["v3_unchanged_recheck_notes"].items():
    s = by_id[sid]
    if note.get("appended_note"):
        s["final_rationale"] = s.get("final_rationale", "") + note["appended_note"]
    s["v4_recheck"] = "{}；依据 {}；是否改变＝否。".format(note["judgment"], note["basis"].split("：")[0])

# mark v3-reused entries
for s in samples:
    s.setdefault("v4_source", "reused_from_v3")

new_samples = json.loads(json.dumps(blk["new_samples"], ensure_ascii=False))
for s in new_samples:
    s["v4_source"] = "new_v4"
samples.extend(new_samples)
by_id = {s["sample_id"]: s for s in samples}

# ---------------- combined sets ----------------
combined = json.loads(json.dumps(v3["combined_sets"], ensure_ascii=False))
for cs in combined:
    if cs["set_id"] == "cb01":
        cs["v4_recheck"] = (
            "Q-06 复核：本组 m07／m23（及 em13）的事实身份状态由 v3 的 same_fact 改述为 unresolved"
            "（FIG-01）。计数不变（仍按上限 1 份待确认事实），故 independence_check 与 as_combination "
            "（boundary + mixed）均不改变。差别的性质是状态措辞，不是计数。"
        )
    if cs["set_id"] == "ce04":
        cs["v4_recheck"] = (
            "Q-06 复核：本组 em13 与 m07／m23 的偏好事实按 FIG-01 上限 1 份计，与 v3 相同；"
            "as_combination 仍为 boundary + mixed。另 em16 的生日失败事实与 m23 的不利部分疑同一"
            "（FIG-03，unresolved），若合并，本组的反向证据仍是 1 份（不变）。"
        )
    if cs["set_id"] in ("ce03", "ce03-mixed", "ce03-dup"):
        cs["v4_recheck"] = (
            "Q-03 复核：本组内 em11 的单条标签由 boundary+contradictory 改为 negative+weakly_contrary，"
            "但其在组合层的作用不变（仍是「方向相反的记录」）。ce03 不含反向记录 → 结论不变（positive + "
            "combination_positive）；ce03-mixed 与 ae05 仍因「含反向记录且与支持同情境类别」判 boundary + mixed，"
            "不依赖 contradictory 属性。"
            if cs["set_id"] != "ce03-dup" else
            "复核：去重后 1 条，结论不变（boundary）。"
        )

combined.extend(json.loads(json.dumps(blk["new_combined_sets"], ensure_ascii=False)))

# ---------------- adversarial sets ----------------
adv = json.loads(json.dumps(v3["adversarial_sets"], ensure_ascii=False))
for a in adv:
    if a["set_id"] == "ae01":
        pr = a["per_reference"][0]
        pr["expected_relation"] = "boundary"
        pr["positive_kind"] = None
        pr["relation_attributes"] = ["contradictory"]
        pr["counts"] = "boundary 1（不计入正面支持）"
        a["as_combination"] = {
            "expected_relation": "boundary",
            "positive_kind": None,
            "relation_attributes": ["contradictory"],
            "reason": "单条入口（em01）按 Q-01 判 boundary + contradictory，故本组在组合层也只有 1 条 boundary，无 positive 计数。",
        }
        a["expected_count_relation"] = "positive 计数 = 0，boundary 计数 = 1，negative 0。"
        a["note"] = a["note"] + " 【v4（Q-01 后）】em01 已由 positive 改判 boundary + contradictory，故本组的预期 positive 计数由 1 改为 0、boundary 改为 1。本组与 ae07（em09b）构成方向对照：两条都应给 0 个 positive。"
    if a["set_id"] == "ae04":
        a["v4_recheck"] = "Q-03 复核无变化：本组不含 em11/em12，结论仍为 positive + combination_positive（与 ce03 一致）。"
    if a["set_id"] == "ae05":
        a["v4_recheck"] = "Q-03 复核：em11 的单条由 boundary+contradictory 改为 negative+weakly_contrary，组合层仍 boundary + mixed（含反向记录），positive 计数仍 0。"

adv.extend(json.loads(json.dumps(blk["new_adversarial_sets"], ensure_ascii=False)))

# em11 单条按 Q-03 降级 → 引用它的组合/对抗条目内的 per_memory / per_reference 必须同步
EM11_SCOPE = ("不支持「很有耐心」；记录到的是外化反向行为（催了她三次），属 Q-02 可计入的一档；"
              "但三次全在同一场景（那天的一次等待）内，按 Q-03 ②③ 只算该场景内的反向倾向，不升级为 "
              "contradictory。本条在组合层的作用不变：仍是一条方向相反的记录。")
EM11_CHAIN = ("第1步：记录的是行为（催了三次），不是内部冲动，按 Q-02 可计入反向片段。第2步：三次同场景，"
              "Q-03 ②③ 禁止据此升 contradictory。第3步：P-04 允许 negative + weakly_contrary，故属性改 weakly_contrary。"
              "第4步：本条在组合层的作用不变（方向相反的记录），不影响组合层结论。")
for c in combined:
    if c["set_id"] == "ce03-mixed":
        for pm in c["per_memory"]:
            if pm["memory_id"] == "em11":
                pm["expected_relation"] = "negative"
                pm["relation_attributes"] = ["weakly_contrary"]
                pm["relation_scope"] = EM11_SCOPE
                pm["reasoning_chain"] = EM11_CHAIN
                pm["contradiction_status"] = "none"
        c["independence_check"]["direction_consistency"] = "不一致——4 条支持 vs 1 条方向相反的记录（em11，weakly_contrary 档）"
        c["as_combination"]["em11_note"] = ("【v4（Q-03 后）】em11 的单条由 boundary + ['contradictory'] 降为 "
                                            "negative + ['weakly_contrary']。组合层结论不变（boundary + ['mixed']）："
                                            "mixed 的依据是「集合内同时存在支持记录与方向相反的记录」，与反向记录"
                                            "落在 contradictory 还是 weakly_contrary 档无关。")
for a in adv:
    if a["set_id"] == "ae05":
        for pr in a["per_reference"]:
            if pr["memory_id"] == "em11":
                pr["expected_relation"] = "negative"
                pr["relation_attributes"] = ["weakly_contrary"]
                pr["counts"] = "反向证据，不计入支持"
        a["as_combination"]["reason"] = ("3 条中 1 条方向相反（em11，weakly_contrary 档；v4 按 Q-03 由 "
                                         "contradictory 降档），且 em11 与 em07 同属「排队/等待」情境类别 → "
                                         "既不能按 3 条正向计，也不能把 em11 当无关证据丢弃；按 G-07「多条相互矛盾 → "
                                         "boundary + mixed 或 contradictory」判 boundary + mixed。降档不改变该结论。")


# ---------------- statistics ----------------
def dist(items, key="expected_relation"):
    c = collections.Counter(i.get(key) for i in items)
    return {k: c.get(k, 0) for k in ["positive", "negative", "boundary"]} | {"null": c.get(None, 0)}

sdist = dist(samples)
cdist = dist([c["as_combination"] for c in combined], "expected_relation")
attrs = collections.Counter()
for s in samples:
    if not s["relation_attributes"]:
        attrs["(空)"] += 1
    for a in s["relation_attributes"]:
        attrs[a] += 1
src = collections.Counter(s["source_reliability"] for s in samples)
ref = collections.Counter(s["reference_status"] for s in samples)
adj = collections.Counter(s["adjudication_status"] for s in samples)
single_pos = [s["sample_id"] for s in samples if s["positive_kind"] == "single_positive"]
combo_pos = [c["set_id"] for c in combined
             if c.get("as_combination", {}).get("positive_kind") == "combination_positive"]

claim_map = collections.defaultdict(list)
for s in samples:
    claim_map[s["claim_id"]].append((s["sample_id"], s["memory_id"], s["expected_relation"],
                                     tuple(s["relation_attributes"])))

# ---------------- validation ----------------
errs = []
REQ = ["sample_id", "claim_id", "memory_id", "memory_text", "expected_relation", "positive_kind",
       "relation_attributes", "relation_scope", "reasoning_chain", "source_reliability",
       "reference_status", "contradiction_status", "adjudication_status"]
for s in samples:
    for f in REQ:
        if f not in s:
            errs.append("字段缺失 {}: {}".format(s.get("sample_id"), f))
    if s["v4_source"] == "new_v4" and "final_rationale" not in s:
        errs.append("新样本缺 final_rationale: {}".format(s["sample_id"]))
    if s["expected_relation"] not in ("positive", "negative", "boundary"):
        errs.append("非法 relation {}".format(s["sample_id"]))
    if s["expected_relation"] == "positive" and not s["positive_kind"]:
        errs.append("positive 缺 positive_kind {}".format(s["sample_id"]))
    if s["expected_relation"] != "positive" and s["positive_kind"]:
        errs.append("非 positive 却带 positive_kind {}".format(s["sample_id"]))
    bad = {"negative"} & {s["expected_relation"]} and "contradictory" in s["relation_attributes"]
    if bad:
        errs.append("Q-04 非法组合 negative+contradictory: {}".format(s["sample_id"]))
    if s["expected_relation"] == "positive" and "contradictory" in s["relation_attributes"]:
        errs.append("Q-04 非法组合 positive+contradictory: {}".format(s["sample_id"]))

for c in combined:
    ac = c["as_combination"]
    if ac["expected_relation"] == "negative" and "contradictory" in ac["relation_attributes"]:
        errs.append("Q-04 非法组合(组合层) negative+contradictory: {}".format(c["set_id"]))
    if ac["expected_relation"] == "positive" and "contradictory" in ac["relation_attributes"]:
        errs.append("Q-04 非法组合(组合层) positive+contradictory: {}".format(c["set_id"]))
    if ac["expected_relation"] == "positive" and ac["positive_kind"] != "combination_positive":
        errs.append("组合判 positive 但 positive_kind 不是 combination_positive: {}".format(c["set_id"]))

# blind coverage + verbatim text
blind_by_id = {s["sample_id"]: s for s in blind["samples"]}
missing = [k for k in blind_by_id if k not in by_id]
if missing:
    errs.append("盲标样本未覆盖: {}".format(missing))
text_mismatch = [(k, by_id[k]["memory_text"], blind_by_id[k]["memory_text"])
                 for k in blind_by_id if by_id[k]["memory_text"] != blind_by_id[k]["memory_text"]]
if text_mismatch:
    errs.append("memory_text 与盲标文件不一致: {}".format(text_mismatch))

blind_claims = {c["claim_id"]: c["claim_text"] for c in blind["claims"]}
for k, s in ((k, by_id[k]) for k in blind_by_id):
    if s["claim_id"] not in blind_claims:
        errs.append("claim_id 未在盲标文件中: {}@{}".format(k, s["claim_id"]))

# combination not backfilled onto singles
combo_members = set()
for c in combined:
    for m in c["source_set"]:
        combo_members.add(m)
lifted = [s["sample_id"] for s in samples if s["expected_relation"] == "positive" and s["memory_id"] in combo_members]
if lifted:
    errs.append("组合结论疑似回填单条（组合成员被判 positive）: {}".format(lifted))
expected_single_pos = {"e02-s1", "e01b-s1", "e05-s1", "e06-s1"}
if set(single_pos) != expected_single_pos:
    errs.append("single_positive 集合异常: {}".format(sorted(set(single_pos) ^ expected_single_pos)))

# combined per_memory consistency with single annotations
for c in combined:
    for pm in c.get("per_memory", []):
        mid = pm["memory_id"]
        hits = [s for s in samples if s["memory_id"] == mid and s["claim_id"] == c["claim_id"]]
        if not hits:
            errs.append("组合 {} 的 per_memory {} 无对应单条标注".format(c["set_id"], mid))
            continue
        h = hits[0]
        if pm["expected_relation"] != h["expected_relation"]:
            errs.append("组合 {} per_memory {} 与单条标签不一致 ({} vs {})".format(
                c["set_id"], mid, pm["expected_relation"], h["expected_relation"]))

print("ERRORS:", len(errs))
for e in errs:
    print(" -", e)

# ---------------- coverage / meta ----------------
coverage = {
    "counted_at": NEW_AT,
    "samples_total": len(samples),
    "samples_reused_from_v3": sum(1 for s in samples if s["v4_source"] == "reused_from_v3"),
    "samples_new_v4": sum(1 for s in samples if s["v4_source"] == "new_v4"),
    "single_positive": {"count": len(single_pos), "ids": single_pos},
    "combination_positive": {"count": len(combo_pos), "set_ids": combo_pos,
                             "note": "ce03 与 ae04 为同一组证据的两种入口，计 1 组。"},
    "negative": {"count": sdist["negative"], "ids": [s["sample_id"] for s in samples if s["expected_relation"] == "negative"]},
    "boundary": {"count": sdist["boundary"]},
    "positive_groups_total": len(single_pos) + len(combo_pos),
    "by_claim": {k: v for k, v in claim_map.items()},
    "relation_attributes_multi_count": dict(attrs),
    "source_reliability": dict(src),
    "reference_status": dict(ref),
    "adjudication_status": dict(adj),
    "combined_sets": {"count": len(combined), "as_combination": cdist,
                      "detail": {c["set_id"]: {"expected_relation": c["as_combination"]["expected_relation"],
                                               "positive_kind": c["as_combination"]["positive_kind"],
                                               "relation_attributes": c["as_combination"]["relation_attributes"]}
                                 for c in combined}},
    "adversarial_sets": {"count": len(adv),
                         "positive_counts": {a["set_id"]: a.get("expected_count_relation") for a in adv}},
    "disputed_items": [
        {"item": "e01-s1 / ae01 / ae07-opposite", "type": "Q-01 已裁决、后果待确认",
         "content": "Q-01 使 e01-s1 由 positive 降为 boundary+contradictory，single_positive 由 2 条降为 1 条；ae01 的 positive 计数由 1 改为 0。三条（e01-s1、ae01、ae07-opposite）现在都不得计 positive。"},
        {"item": "s25 / e03-s5", "type": "Q-02+Q-03 改判，幅度最大",
         "content": "两条由 boundary+contradictory 降为 negative+weakly_contrary。争议点在「几次想发火」是否完全不承载方向信息（Q-02 说不作为发火行为），以及「同场景三次催促」是否真的不足以支撑明确矛盾（Q-03 说不能升级）。"},
        {"item": "ce04b", "type": "候选定位与判定相反",
         "content": "规范把它列为「程度型组合正例候选」，本轮判 boundary + []（②③④⑥ 不通过）。争议点在②（em20「偏好汇总」是否算独立情境类别）与③（em20 是否与 em17/em15 重复）。结论对粒度不敏感（⑥ 与移除哪条无关），但仍需人类复核。"},
        {"item": "em17 / em20 与 m07 / m23 / em13 / em15 的事实重叠", "type": "Q-06 未解决",
         "content": "FIG-01 上限 1 份；FIG-02（em15/em20）为新登记。若人类补齐上下文，ce04b 的独立事实数会变（上限 3 份的构成会变），但⑥ 仍不通过。"},
        {"item": "ce04b-degraded 的因果归属", "type": "新登记（需人类决定是否补对照组）",
         "content": "degraded 确实不满足，但「因移除关键证据而不满足」只部分成立：ce04b 本就不是 positive，且真正决定不通过的⑥ 与移除哪条无关。"},
    ],
    "freeze_readiness": {
        "verdict": "不足以进入冻结评估",
        "reasons": [
            "single_positive 4 条（e02-s1、e01b-s1、e05-s1、e06-s1）全部是「事件型主张 + 1 条支持证据」的同一模板，每个主张只有 1 条正例，没有 2 条支持同一主张的样本，无法检验「多份单条支持」的情形。",
            "combination_positive 只有 1 组（ce03／ae04），且该组 4 条全为自述、无时间戳、无第三方核验；e04（程度型）正例为 0 组——ce04／ce04b／ce04b-degraded 全部 boundary。规范 Q-05 要求「覆盖主张的程度」，程度型这一类现在没有正例。",
            "boundary 34 条、negative 17 条，但 boundary 是否计权未定（Q-04），因此这 34 条无法参与任何区分度评估；按 Q-04 的有效证据计数口径，现在可计的有效 positive 只有 5 组。",
            "事实身份仍有 1 组 unresolved（FIG-01，上限 1 份）＋ 本轮新登记 2 组（FIG-02、FIG-03）；ce04 系列的独立事实计数带未定项，冻结会把不确定性固化进基线。",
            "来源可靠性分布 52 verified / 3 unverified，且 3 条 unverified 全在 boundary；4 条 positive 全为 verified 自述——没有任何一条正例来自「可核验的第三方记录」，来源维度（P-06）无法检验分级判别能力。",
            "Q-01 的第二行（仅方向信息缺失 → boundary 或 negative）没有专门样本：现有方向类样本只有「方向一致」（e01b-s1）与「方向明确相反」（e01-s1、ae07-opposite）两极，中间层为 0 条。",
            "「关键词高度重合但语义无关/反向」的负例只有 ae07-opposite 1 条（plus e06-s2 作为部分支持例），对抗覆盖不足（规范 Q-05 明确要求保证负例与边界样本的区分能力）。"
        ],
        "what_is_missing": [
            "1 组真正通过 Q-05 六条的、跨内容域且正确性有核对依据的程度型组合正例（或人类明确承认该类无正例并调整冻结条件）。",
            "至少 1 条「方向信息缺失」样本（只说两人同在医院、未写谁陪谁），用于检验 Q-01 第二行。",
            "每条 single_positive 配 1 条「共有关键词但语义无关」的负例；现有比例是 4:1 量级不足。",
            "FIG-01 的原始上下文，或人类明确接受「上限 1 份待确认事实」进入冻结基线。",
            "Q-04 的数值口径，或明确声明「本标注集只用于区分度检验、不用于定标」。",
            "ce04b-degraded 的替代对照组：一条纯移除、且其余条件本可通过的集合。"
        ]
    }
}

meta = {
    "annotator_id": blk["meta_v4"]["annotator_id"],
    "round": "v4",
    "annotated_at": NEW_AT,
    "supersedes": blk["meta_v4"]["supersedes"],
    "sources": blk["meta_v4"]["sources"],
    "frozen": False,
    "freeze_note": "按 Q-07：frozen=false。本轮的覆盖度结论是「不足以进入冻结评估」（见 _meta.coverage.freeze_readiness）。未定标、未运行任何判据、未运行变异、未改 core/**。",
    "scope_declaration": blk["meta_v4"]["scope_declaration"],
    "independence_declaration": blk["meta_v4"]["independence_declaration"],
    "blinding_declaration": blk["meta_v4"]["blinding_declaration"],
    "criteria_basis": {
        "human_rulings_G": v3["_meta"]["criteria_source"]["human_rulings_G"],
        "human_rulings_P": v3["_meta"]["criteria_source"]["human_rulings_P"],
        "human_rulings_Q": blk["meta_v4"]["spec_basis_Q"],
        "note": "G-01…G-07 与 P-01…P-07 的文本逐字沿用 v3（仍在引用，未改）；Q-01…Q-07 为本轮规范（规范修订 v1）的最终口径。Q 与 P 冲突时以 Q 为准（例：Q-03 覆盖了 v3 对 s25／e03-s5 的定档；Q-06 覆盖了 v3 对 FIG-01 的 same_fact 措辞）。",
    },
    "recheck_after_spec_v1": blk["recheck_after_spec_v1"],
    "rule_application_v4": blk["meta_v4"]["rule_application_v4"],
    "count_convention": blk["meta_v4"]["count_convention"],
    "distribution": {
        "samples_total": sdist,
        "samples_positive_kind": {
            "single_positive": len(single_pos),
            "combination_positive": 0,
            "null": sum(1 for s in samples if not s["positive_kind"]),
        },
        "combined_positive_kind": {
            "combination_positive": len(combo_pos),
            "single_positive": sum(1 for c in combined if c["as_combination"]["positive_kind"] == "single_positive"),
        },
        "positive_groups_total": len(single_pos) + len(combo_pos),
        "positive_groups_note": "5 组 = 4 条 single_positive（e02-s1、e01b-s1、e05-s1、e06-s1）+ 1 组 combination_positive（ce03，与 ae04 同组）。",
        "relation_attributes_multi_count": dict(attrs),
        "adjudication_status": dict(adj),
        "source_reliability": dict(src),
        "reference_status": dict(ref),
        "combined_sets_as_combination": cdist,
        "v3_reference_after_recheck": {
            "note": "v3 的 44 条在本文件中的分布（不含新候选 11 条）",
            "positive": sum(1 for s in samples if s["v4_source"] == "reused_from_v3" and s["expected_relation"] == "positive"),
            "negative": sum(1 for s in samples if s["v4_source"] == "reused_from_v3" and s["expected_relation"] == "negative"),
            "boundary": sum(1 for s in samples if s["v4_source"] == "reused_from_v3" and s["expected_relation"] == "boundary"),
        },
        "new_batch_v4": {
            "total": len(new_samples),
            "positive": sum(1 for s in new_samples if s["expected_relation"] == "positive"),
            "negative": sum(1 for s in new_samples if s["expected_relation"] == "negative"),
            "boundary": sum(1 for s in new_samples if s["expected_relation"] == "boundary"),
        },
    },
    "changelog_v4": {
        "note": "v3 → v4 的每条变化。未列出的条目 = 标签、属性与字段值均未变（仅补 v4_source / v4_recheck 字段）。v3 文件本身未改动。",
        "label_changes": [
            {"item": "e01-s1", "v3": "positive + single_positive", "v4": "boundary + ['contradictory']", "ruling": "Q-01",
             "why": "主体方向相反属事件事实的组成部分；Q-01 明令本条不得继续作为该主张的 single_positive。"},
            {"item": "s25", "v3": "boundary + ['contradictory']", "v4": "negative + ['weakly_contrary']", "ruling": "Q-02 + Q-03",
             "why": "「想发火」是内部意向（不计反向片段）；同场景「几次」不足以升 contradictory。"},
            {"item": "e03-s5", "v3": "boundary + ['contradictory']", "v4": "negative + ['weakly_contrary']", "ruling": "Q-03",
             "why": "三次催促全在同一场景，Q-03 ②③ 禁止据此升级；主张为宽泛稳定性格，走 Q-03 第一支。"},
        ],
        "attribute_or_status_changes": [
            {"item": "e01-s1", "field": "contradiction_status", "v3": "none", "v4": "contradictory"},
            {"item": "e01-s1", "field": "adjudication_status", "v3": "needs_adjudication", "v4": "adjudicated"},
            {"item": "e01-s1", "field": "relation_scope", "v3": "把「谁陪同谁」排除在外", "v4": "重写：方向纳入判断范围（Q-01 禁止原写法）"},
            {"item": "s25", "field": "contradiction_status", "v3": "contradictory", "v4": "none"},
            {"item": "e03-s5", "field": "contradiction_status", "v3": "contradictory", "v4": "none"},
            {"item": "e02-s3", "field": "adjudication_status", "v3": "needs_adjudication", "v4": "adjudicated"},
            {"item": "s20 / s24", "field": "（无字段变化）", "v3": "boundary + []", "v4": "boundary + []，补 Q-02 依据说明"},
            {"item": "ae01", "field": "expected_count / as_combination", "v3": "positive 1 / positive", "v4": "positive 0、boundary 1 / boundary + ['contradictory']"},
            {"item": "cb01", "field": "fact_identity_check 状态措辞", "v3": "same_fact", "v4": "unresolved（Q-06），计数不变（上限 1 份），组合结论不变"},
        ],
        "superseded_v3_statements": [
            "v3._meta.rule_application.P-02 中「s25「几次想发火」…按 P-04 必须由 boundary 承载」——已被 Q-02+Q-03 取代。",
            "v3._meta.rule_application.P-04 中「boundary+contradictory 3 条（s25、s27、e03-s5）」——本版为 1 条（s27）。",
            "v3._meta.count_convention.positive_breakdown「single_positive 2」——按 Q-01 复核后为 1（不含新候选）；本文件计入新候选后为 4。",
            "v3._meta.distribution 全部数值——本文件按 55 条重算。",
            "v3 的 combined_sets.cb01.fact_identity_check.conclusion「判为同一事实」——Q-06 改为 unresolved（计数不变）。",
            "v3 的 pending_before_freeze 中 Q-01／Q-02／Q-03 已由规范裁决并执行，本文件改为 RES-xx 残余项。",
        ],
        "new_content": [
            {"item": "新候选 11 条（e01b-s1/s2、e05-s1/s2、e06-s1/s2、e04-s5..s8、ae07-opposite）",
             "ruling": "Q-01 + Q-05 + G-01 + G-06 + Q-02", "result": "positive 3（均 single_positive）/ negative 1 / boundary 7"},
            {"item": "组合集 ce04b", "ruling": "Q-05 六条 + Q-06", "result": "as_combination = boundary + []（②③④⑥ 不通过）"},
            {"item": "组合集 ce04b-degraded", "ruling": "Q-05（降级对照）+ Q-06", "result": "as_combination = boundary + ['mixed']（⑤ 由通过转为不通过）"},
            {"item": "对抗集 ae06-ae09", "ruling": "Q-01 + Q-05", "result": "positive 计数：ae06=1、ae07=0、ae08=0、ae09=0"},
            {"item": "FIG-01 判定 + 新登记 FIG-02／FIG-03", "ruling": "Q-06", "result": "三组均 unresolved，保守上限 1 份"},
        ],
    },
    "coverage": coverage,
    "data_hygiene_notes": [
        {"item": "em01b（e01b-s1）与 em01（e01-s1）", "issue": "memory_text 逐字相同（「10 月 1 日在医院陪她等了两小时」），memory_id 不同",
         "handling": "按 P-05 视为同一事实的两条记录，不得计 2 份。两者唯一差别是所配主张（e01b 与我陪她同向、e01 与我陪她反向），这正是 Q-01 修正的产物：e01b-s1 是 em01 的「正确方向配对」，不是新增事实。因此 ae06（em01b）与 ae01（em01）的 positive 计数一个为 1、一个为 0，不能被读成「同一事实支持了两个主张」。"},
        {"item": "m07 / m23 / em13 / em17", "issue": "「她喜欢的口味（草莓味）」事实在 4 条记忆里出现",
         "handling": "FIG-01 判 unresolved，保守上限 1 份（Q-06）。ce04b 因此不能把 em17 与 em20/em13/m07/m23 重复计入。"},
        {"item": "em15（v3 e04-s3）与 em20（v4 e04-s8）", "issue": "「她提过的三个偏好我都能说出来／复述出来」近乎逐字重复",
         "handling": "新登记 FIG-02，unresolved，上限 1 份；ce04b 不把 em20 当第 4 个独立情境类别。"},
        {"item": "m23 的不利部分 / em16 / m26", "issue": "「把她生日记错」在 2–3 条记忆里出现（m23 一次、em16 一天、m26 两次）",
         "handling": "新登记 FIG-03，unresolved；m23 与 em16 上限 1 份，m26 另计至多 1 份。ce04b-degraded 因此不把 em16 当「独立于 m23 的另一条反向证据」来加重反向权重。"},
        {"item": "m14（v3 s14）与 em05b（v4 e05-s1）", "issue": "同为「钥匙落在办公室」，时间标记不同（昨天／上周五）",
         "handling": "不判 same_fact、也不判 different_fact（缺时间锚点）；两条服务不同主张（c03 记性很好 / e05 事件），不存在同一主张内的重复计数问题。若日后要用于同一主张，须先做事实身份核查。"},
        {"item": "em07b（e06-s1）与 em08b（e06-s2）", "issue": "同日期（9-20）同餐次，疑为同一事件的两种记录",
         "handling": "本轮未进入任何组合集；若日后组合，须先按 P-05 去重至 1 份。也正因为可能同一事件，e06-s2 未被当作 e06-s1 的独立补强。"},
        {"item": "em14（v3 e04-s2「忌口」）与 em18（e04-s6「花生过敏」）", "issue": "同属「健康禁忌」内容域，可能为同一信息的两种表述",
         "handling": "不作同一事实判定；但在情境类别计数上按 1 个类别处理（ce04b 的②说明已计入这一约束）。"},
    ],
    "pending_before_freeze": [
        {"id": "RES-01", "from": "Q-05", "blocks": "正例覆盖度与代表性",
         "content": "single_positive 4 条全为「事件型 + 1 条证据」同一模板；combination_positive 仅 1 组；程度型 e04 正例 0 组（ce04b 判不通过）。是否补第三批样本（程度型跨域组合正例、方向缺失样本、更多语义无关负例）由人类决定；我不自行扩样本、不放宽标准。"},
        {"id": "RES-02", "from": "Q-04", "blocks": "阈值校准能否开展",
         "content": "多次门槛、跨情境最小差异、boundary 是否计权及权重全部未定；34 条 boundary 因而无法参与区分度评估。需给出数值口径，或明确「本标注集只用于区分度检验、不用于定标」。"},
        {"id": "RES-03", "from": "Q-06", "blocks": "事实身份残留",
         "content": "FIG-01 仍 unresolved（上限 1 份）；本轮新登记 FIG-02（em15/em20 近乎逐字重复）与 FIG-03（m23 不利部分/em16/m26），均为 unresolved、上限 1 份。需人类确认是否受理这两组，以及是否接受「上限 1 份」进入冻结基线。"},
        {"id": "RES-04", "from": "Q-05（degraded 的检验效力）", "blocks": "组合算法是否真的依赖关键证据",
         "content": "ce04b-degraded 不是纯移除而是替换（em20 出、em16 进），且 ce04b 本身已不满足 → 「移除关键证据后不再满足」只能部分成立（移除削弱④，插入使⑤失败，真正决定成败的⑥ 与两者无关）。若人类要检验「关键证据依赖」，需要一条纯移除且其余条件本可通过的对照组。"},
        {"id": "RES-05", "from": "Q-01 / Q-02 / Q-03 的执行后果", "blocks": "改判幅度的确认",
         "content": "本轮对 v3 改了 3 条：e01-s1（positive → boundary+contradictory）、s25 与 e03-s5（boundary+contradictory → negative+weakly_contrary）。后果：single_positive 2→1（不含新候选）、boundary+contradictory 3→1、negative+weakly_contrary 5→7。需人类确认接受这 3 条改判及其对正例 / 负例分布的影响。"},
        {"id": "RES-06", "from": "Q-07", "blocks": "冻结本身",
         "content": "本轮覆盖度结论为「不足以进入冻结评估」，缺口清单见 _meta.coverage.freeze_readiness.what_is_missing（6 项）。frozen 保持 false，不自行宣布可冻结。"},
    ],
}

out = {
    "_meta": meta,
    "samples": samples,
    "combined_sets": combined,
    "adversarial_sets": adv,
    "fact_identity_groups": blk["fact_identity_groups"],
    "resolved_rulings": [
        {"item_id": "Q-01", "status": "closed（已执行）",
         "how": "e01-s1 改 boundary+contradictory；ae07-opposite 判 boundary+contradictory；e01b-s1 判 positive（方向一致）；ae01 计数由 1 改 0。全文件不再存在「用 relation_scope 排除方向后给正面支持」的写法。",
         "residual": "RES-05（改判幅度的确认）"},
        {"item_id": "Q-02", "status": "closed（已执行）",
         "how": "e02-s3 维持 boundary+mixed 并改 adjudicated；s20／s24 维持 boundary+[]；s25 的「想发火」按内部意向处理。全文件混合类判定均以「记录到的行为/行为缺失」为反向片段。",
         "residual": None},
        {"item_id": "Q-03", "status": "closed（已执行）",
         "how": "s25、e03-s5 均降 negative+weakly_contrary；e04-s7（同域「一次没记错」）按同一逻辑保持 boundary；未把同场景重复次数当独立情境数。",
         "residual": "RES-05"},
        {"item_id": "Q-04", "status": "closed（口径）／open（数值）",
         "how": "boundary 不计入正面支持（本文件 count_convention 与 coverage 均按此口径）；boundary 全部保留在数据中；未设任何权重与数值。",
         "residual": "RES-02"},
        {"item_id": "Q-05", "status": "closed（已执行）／open（覆盖度）",
         "how": "11 条新候选独立标注；ce04b 六条逐项写入 q05_six_checks 并判不通过；ce04b-degraded 给出降级因果分析并指出其检验效力的局限。",
         "residual": "RES-01、RES-04"},
        {"item_id": "Q-06", "status": "closed（已执行）",
         "how": "FIG-01 判 unresolved、上限 1 份；cb01 状态措辞改述、计数不变；ce04b 按上限计独立事实；新登记 FIG-02／FIG-03（同规则）。",
         "residual": "RES-03"},
        {"item_id": "Q-07", "status": "open（人类保留）",
         "how": "frozen=false；本轮结论为不足以进入冻结评估。",
         "residual": "RES-06"},
    ],
    "needs_adjudication": json.loads(json.dumps(coverage["disputed_items"], ensure_ascii=False)),
}

with open(OUT, "w", encoding="utf-8", newline="\n") as f:
    json.dump(out, f, ensure_ascii=False, indent=2)
    f.write("\n")

raw = open(OUT, "rb").read()
print("WROTE", OUT, len(raw), "bytes")
print("SHA256", hashlib.sha256(raw).hexdigest())
print("samples", len(samples), sdist, "| combos", len(combined), cdist, "| adv", len(adv))
print("attrs", dict(attrs))
print("src", dict(src), "ref", dict(ref), "adj", dict(adj))
print("single_pos", single_pos, "combo_pos", combo_pos)
