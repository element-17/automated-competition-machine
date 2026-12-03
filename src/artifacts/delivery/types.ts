export type RequirementCheck = {
  id: string;
  requirement: string;
  status: "passed" | "failed" | "unverified";
  details: string[];
  actual?: number;
  minimum?: number;
  maximum?: number;
  unit?: string;
};

export type Bounds = { minimum?: number; maximum?: number };

export type ArtifactMetrics = {
  path: string;
  bytes: number;
  characters?: number;
  /** 纯中文汉字计数（\p{Script=Han}），供“1800至3000汉字”类规则与评审精确核验。 */
  hanCharacters?: number;
  words?: number;
  pages?: number;
  width?: number;
  height?: number;
  dpi?: number;
  entries?: string[];
  /** 工作簿的工作表数与总数据行数（xlsx）。 */
  sheets?: number;
  rows?: number;
  /** Word 文档里实际存在的栏目标签（“团队名称：”），用于核对报名表字段。 */
  fields?: string[];
  /** 按真实标签位置读取的值；存在栏目不等于已经填写。 */
  fieldValues?: Record<string, string[]>;
  /** 实际嵌入的图片对象数（DOCX / PDF / PPTX）。 */
  imageCount?: number;
  /** 实际表格数（DOCX）。 */
  tableCount?: number;
  /** 从 DOCX XML 读取的真实样式元数据，供评审直接核验字体、字号和行距。 */
  typography?: {
    bodyFont?: string;
    bodySizePt?: number;
    lineSpacing?: number;
  };
  /** 导出的全文，用于核对“稿末注明姓名、联系电话”这类内容要求。 */
  text?: string;
  errors: string[];
};

export type NamingValues = Partial<
  Record<
    | "name"
    | "school"
    | "college"
    | "teamName"
    | "advisor"
    | "studentId"
    | "workTitle",
    string
  >
>;
