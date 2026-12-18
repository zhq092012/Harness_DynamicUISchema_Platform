import { reportDocumentSchema, type ReportDocument } from "@/schema/reportSchema";
import { demoAnomalies, demoEvidence, demoRootIds, demoStages, type DemoArtifact } from "@/cloudmap/cloudMapDemo";
import type { DemoQuerySnapshot } from "@/cloudmap/cloudMapDemoPreparation";

type DossierContext = {
  artifact: DemoArtifact;
  blue: DemoArtifact;
  red: DemoArtifact | undefined;
  evidence: ReturnType<typeof demoEvidence>;
  lineage: DemoArtifact[];
};
type ChapterBody = {
  title: string;
  summary: string;
  sections: string[];
  paragraphs: { h: string; t: string }[];
  tables: { headers: string[]; rows: string[][] }[];
};

function chapter(title: string, summary: string, section: string, detail: string, rows: string[][]): ChapterBody {
  return {
    title, summary, sections: [section], paragraphs: [{ h: section, t: detail }],
    tables: [{ headers: ["字段", "演示记录", "来源或核验状态"], rows }]
  };
}

function planChapters({ artifact, blue, red, evidence, lineage }: DossierContext): ChapterBody[] {
  const opposing = artifact.stage === 5;
  const plan = lineage.find((item) => item.stage === 3);
  const material = evidence.map((item) => item.id).join("、");
  const area = [...new Set(evidence.map((item) => item.regionId))].join("、");
  const mapRows = evidence.map((item) => [item.id, item.segments ? "分段插值轨迹" : item.track ? "静态测绘线" : "单点记录", item.source]);
  const note = opposing ? "红方对蓝方输入进行独立复核并登记防护准备。" : "蓝方汇总外部观测材料、竞争解释和教学复核条件。";
  return [
    chapter("文档总则与编制规范", note, "版本与引用", "每个版本固定引用其输入记录，审阅状态和资料缺口随版本保存。",
      [["当前文书", artifact.ref, "云图内置案例"], ["父级版本", artifact.sourceRefs.join("、"), "版本记录"], ["审阅状态", "待人工确认", "演示"]]),
    chapter(opposing ? "应对任务与观测环境" : "任务与观测环境", plan?.summary ?? artifact.summary,
      "区域与窗口", "观测窗口统一按 UTC 阅读。示例区域仅用于对照图层。",
      evidence.map((item) => [item.regionId, item.window, item.id])),
    chapter(opposing ? "防护对象与观测资产" : "观测对象与资料清单", "登记当前想定中的演示对象。",
      "对象清单", "以案例中的设备编号作为身份键，跨来源的同名记录仍需校验。",
      evidence.map((item) => [item.name, item.equipment.join("、"), item.id])),
    chapter(opposing ? "防护复核优先级" : "观测记录复核排序", "按证据冲突和覆盖缺口确定复核顺序。",
      "排序依据", "先检查影响多条记录的公共前提，再逐条核查来源差异。",
      [["优先复核", artifact.gap, plan?.ref ?? artifact.ref], ["其次复核", "核对采集时段与发布时段", material]]),
    chapter("证据对应与影响评估", "追踪从观测记录到判断之间的引用。",
      "证据关联", "每条记录的贡献与其来源一同登记，来源独立性由人工检查。",
      evidence.map((item) => [item.id, item.summary, item.source])),
    chapter(opposing ? "应对任务清单" : "审阅任务清单", note, "任务登记",
      "任务完成条件包括引用可打开、复核意见已记录、责任人已确认。",
      [["来源复核", "核对样例台账及时间字段", material], ["协调复核", opposing ? "确认模拟告警的接收角色" : "确认独立复核的负责人", artifact.ref]]),
    chapter(opposing ? "应对主计划" : "审阅主计划", "准备、复核和归档使用相同的版本引用。",
      "执行顺序", "先确认案例范围，再复核有争议的记录，最后归档结论和未决事项。",
      [["准备", "锁定想定版本", plan?.ref ?? artifact.ref], ["复核", artifact.gap, "待确认"], ["归档", "记录审阅意见及来源链接", "待审阅"]]),
    chapter("观测轨迹与区域记录", "本章与工作区点、线、区域对象对应。", "轨迹说明",
      "带时间的样本按区段回放。静态几何用于浏览，区段之间的观测缺口保持断开。", mapRows),
    chapter(opposing ? "值守与模拟告警" : "观测值守与通知", "记录演示活动中的异常告知流程。",
      "通知记录", "模拟通知需保留发起原因、接收确认与复核状态。",
      [["发现来源冲突", "登记冲突并通知复核席", material], ["确认观察缺口", "收集人工补证意见", "待确认"]]),
    chapter("资料保障与交接", "列出资料复核的依赖与交接顺序。", "交接材料",
      "记录索引、采集时间、处理版本和负责人。缺少原始材料时保留待确认状态。",
      [["资料清单", material, "演示数据包"], ["交接事项", artifact.gap, "待确认"]]),
    chapter("数据完整性合查", "核对记录、版本与图层数据的标识一致性。", "完整性检查",
      "所有正文引用应能回到运行快照中的对象，地图上的位置只对应内置演示记录。",
      [["对象范围", area, "案例区域"], ["版本链", lineage.map((item) => item.ref).join(" → "), "运行快照"]]),
    chapter("观测条件与时间窗口", "统一时间基准并保留观测空窗。", "窗口登记",
      "当前案例使用 UTC。轨迹游标只在已登记样本区段内更新对象位置。",
      evidence.map((item) => [item.id, item.window, item.segments ? "保留缺测边界" : "静态资料或单点"])),
    chapter("区域覆盖与防护边界", "登记地图上已有的观测范围。", "边界说明",
      "演示区多边形表示资料覆盖的讨论范围，区域外的内容需要额外材料。",
      [["区域编号", area, "区域图层"], ["覆盖缺口", artifact.gap, "待补材料"]]),
    chapter("补充材料与交叉验证", "为每个未确认的前提登记复核动作。", "期望材料",
      "复核者检查来源是否独立、记录对象是否匹配及时间基准能否对齐。",
      [["关键缺项", artifact.gap, "待补证"], ["复核对象", plan?.name ?? artifact.name, plan?.ref ?? artifact.ref]]),
    chapter("特别说明与应急协调", note, "异常处置约定",
      "演示中遇到版本冲突时暂停出具结论，保留两个版本并登记差异。需要协调时记录问题和反馈。",
      [["版本冲突", "核对所引用的产物版本", artifact.sourceRefs.join("、")], ["协调记录", "留言与复核结果", "待补录"]]),
    chapter("评估指标与通过条件", "用可核验的条件约束评估结论。", "通过条件",
      "只有在证据可定位、时间可比较且竞争解释已检查时，相关结论才能进入已复核栏。",
      [["证据可定位", `${evidence.length} 条演示记录`, "已登记"], ["时间可比较", "统一 UTC 后继续核对", "待确认"], ["争议已处理", artifact.gap, "待确认"]]),
    chapter("约束与合格检查", "检查引用和数据范围是否符合本次运行。", "检查条目",
      "检查各阶段来源引用、版本边界、数据口径及发布前审阅。",
      [["引用版本", artifact.sourceRefs.join("、"), "当前快照"], ["发布审阅", "等待人工确认", "待确认"]]),
    chapter("决策点与剩余风险", "保留解释分歧，并明确重新复核的条件。", "决策登记",
      "如补证支持竞争解释，重新选择上游分支并生成新版本，从历史保留旧的判断依据。",
      [["暂缓结论", artifact.gap, "复核条件未齐"], ["重开评估", "补证或上游版本变化", "运行历史"]]),
    chapter("系统实现与版本对照", "蓝红文档沿用同一章节编号，来源可回跳。", "版本对照",
      opposing ? "红方草案从选定蓝方草案建立引用，独立登记防护建议与待补材料。" : "本章登记后续方案使用的蓝方版本和上游想定。",
      [["蓝方版本", blue.ref, "蓝方草案"], ["红方版本", red?.ref ?? "待生成", "红方草案"], ["想定版本", plan?.ref ?? "待确认", "意图汇聚"]]),
  ];
}

function appendices({ artifact, blue, red, evidence, lineage }: DossierContext): ChapterBody[] {
  return [
    chapter("术语与缩略语", "解释页面和文书共同使用的编号。", "术语表", "编号中的版本后缀可用于定位具体产物。",
      [["AN", "异常观测", "分析栏"], ["TG / CG", "判性分组 / 通道摘要", "关系图"], ["@版本", "产物修订号", "运行历史"]]),
    chapter("想定假定与限制", "记录适用范围和待确认前提。", "限制记录", "案例中的地理、时间和对象标识均为教学演示口径。",
      [["资料边界", "内置演示案例", artifact.source], ["未决事项", artifact.gap, "待确认"]]),
    chapter("校验记录", "保留七步结果的版本链。", "依赖检查", "检查父项是否为同一分支已取得的产物。",
      lineage.map((item) => [demoStages[item.stage].label, item.ref, item.sourceRefs.join("、")])),
    chapter("数据字典", "记录对象、上游与证据字段。", "字段说明", "同一引用在分析关系图与 DOCX 中使用相同的编号。",
      [["id", "业务对象编号", "保持稳定"], ["sourceRefs", "直接上游产物版本", "保存快照"], ["anomaly", "原始观测 ID", "可多条"]]),
    chapter("样例数据包", "列出本分支引用的异常。", "样例材料", "对照分析栏中的摘要和时间窗口可复核本分支的输入。",
      evidence.map((item) => [item.id, item.name, item.source])),
    chapter("轨迹与区域索引", "提供图层对象编号及轨迹类型。", "空间索引", "回放依据离散样本，缺测保留边界。",
      evidence.map((item) => [item.regionId, item.id, item.segments ? "插值样本" : "静态几何"])),
    chapter("蓝红章节对照", "同号章节用于定位，再按各自视角复核内容。", "文书对照", "编号和版本同时使用可避免混淆重跑前后的记录。",
      [["蓝方", blue.ref, "第 0–18 章 / 附录 A–H"], ["红方", red?.ref ?? "待生成", "第 0–18 章 / 附录 A–H"]]),
    chapter("审阅与修订记录", "展示当前保存版本及后续复核事项。", "修订台账", "上游版本变化后生成新的文书版本。",
      [["当前版本", artifact.ref, "待复核"], ["下次复核", artifact.gap, "待确认"]]),
  ];
}

function assessment({ artifact, blue, red, evidence, lineage }: DossierContext): ChapterBody[] {
  return [
    chapter("输入与版本", "评估绑定同一分支的蓝红草案。", "评估对象", "版本引用保留在报告中，便于回到当时的输入。",
      [["蓝方方案", blue.ref, "已绑定"], ["红方方案", red?.ref ?? "待确认", "当前分支"]]),
    chapter("证据质量", "本次仅使用内置演示观测记录。", "材料质量", "原始附件与独立性仍需在真实复核场景中另行检查。",
      evidence.map((item) => [item.id, item.summary, item.source])),
    chapter("假设一致性", "对照意图、蓝方和红方的引用关系。", "版本检查", "引用链由产物版本和原始异常编号组成。",
      lineage.map((item) => [demoStages[item.stage].label, item.ref, item.sourceRefs.join("、")])),
    chapter("防护覆盖", "检查观测、通知和协调准备。", "覆盖审查", "已登记监测对象与告警协调安排，覆盖缺口仍待补证。",
      [["监测对象", `${evidence.length} 条异常记录`, "已登记"], ["协调确认", "复核告警的接收和反馈", "待确认"]]),
    chapter("待确认事项", "未核验的问题保留在最终报告中。", "复核记录", "补证后可重选上游分支并生成新评估。",
      [["首要缺项", artifact.gap, "待补证"], ["审阅状态", "演示草案待签核", "待确认"]]),
  ];
}

export function buildDemoDocument(artifact: DemoArtifact, artifacts: DemoArtifact[], query?: DemoQuerySnapshot): ReportDocument {
  const byRef = new Map(artifacts.map((item) => [item.ref, item]));
  const ordered = new Set<DemoArtifact>();
  // SDK 产物在无异常输入时可能把自身 ref 写进 sourceRefs；用 visiting 做环检测，
  // 避免沿 sourceRefs 递归时回到自身导致栈溢出。保持后序遍历顺序不变。
  const visiting = new Set<DemoArtifact>();
  function visit(item: DemoArtifact) {
    if (ordered.has(item) || visiting.has(item)) return;
    visiting.add(item);
    for (const ref of item.sourceRefs) {
      const parent = byRef.get(ref);
      if (parent) visit(parent);
    }
    visiting.delete(item);
    ordered.add(item);
  }
  visit(artifact);
  const lineage = [...ordered];
  const blue = lineage.find((item) => item.stage === 4);
  if (!blue) throw new Error("文书缺少蓝方版本引用");
  const red = lineage.find((item) => item.stage === 5);
  // SDK 案例（铁穹 / 史诗怒吼）的异常 ID 不在内置演示数据里，demoEvidence 会返回空；
  // 空 evidence 会让正文表格的 rows 为空，违反 reportSchema 的「至少 1 行」而抛 ZodError。
  // 回退到内置演示异常，保证表格始终有可渲染内容。
  const matchedEvidence = demoEvidence(demoRootIds(artifact));
  const evidence = matchedEvidence.length ? matchedEvidence : demoAnomalies;
  const context = { artifact, blue, red, evidence, lineage };
  const isAssessment = artifact.stage === 6;
  const chapters = isAssessment ? assessment(context) : [...planChapters(context), ...appendices(context)];
  if (query) {
    chapters[0].sections.push("战场与主题查询");
    chapters[0].tables.push({
      headers: ["字段", "查询快照"],
      rows: [
        ["战场", query.battlefield.name], ["主题", query.topic.name],
        ["有效时间（UTC）", `${query.window.start} 至 ${query.window.end}`],
        ["查询快照编号", query.id], ["数据集版本", query.datasetVersion],
      ],
    });
  }
  const title = isAssessment ? "综合评估报告" : artifact.stage === 4 ? "蓝方方案草案" : "红方应对方案草案";
  return reportDocumentSchema.parse({
    version: "1.0", type: "business-report",
    metadata: {
      id: query ? `${artifact.ref}-${query.id}` : artifact.ref,
      title, subtitle: query ? `${query.battlefield.name}｜${query.topic.name}` : "北大西洋观测复核｜内置演示", reportNo: artifact.ref,
      author: "云图分析", subject: lineage.find((item) => item.stage === 3)?.name
    },
    summary: { title: "摘要", content: artifact.summary, keyFindings: [artifact.gap], conclusion: "待人工确认" },
    sections: chapters.map((item, index) => {
      const appendix = index >= 19;
      const number = appendix ? String.fromCharCode(65 + index - 19) : String(isAssessment ? index + 1 : index);
      return {
        id: `${artifact.ref}-${number}`,
        title: `${appendix ? `附录 ${number}` : `第 ${number} 章`} · ${item.title}`,
        description: item.summary,
        blocks: [
          ...item.paragraphs.map(({ h, t }, i) => ({
            id: `${artifact.ref}-${number}-p${i}`, type: "paragraph", content: `${h}  ${t}`,
          })),
          ...item.tables.map((table, i) => ({
            id: `${artifact.ref}-${number}-t${i}`, type: "table",
            caption: `表 ${number}-${i + 1} · ${item.sections[i] ?? item.title}`, ...table,
          })),
        ],
      };
    }),
  });
}
