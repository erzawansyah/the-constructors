import { MonoNumber } from "@/components/atoms/MonoNumber";
import { StageCell } from "@/components/molecules/MemberChip";
import { ReportSection } from "@/components/molecules/ReportSection";
import { ReportTable } from "@/components/molecules/ReportTable";
import type { RunReport } from "@/agents/reporter/schemas";

export type ReportModelsProps = {
  models: RunReport["models"];
  config: RunReport["config"];
  /** Committee member names by stage; a stage without a name keeps its raw code. */
  memberNames?: Readonly<Partial<Record<string, string>>>;
  labels: {
    sectionModels: string;
    sectionConfig: string;
    table: {
      stage: string;
      judge: string;
      prompt: string;
      prompt_version: string;
      vendor: string;
      model: string;
      temperature: string;
      calls: string;
      file: string;
      hash: string;
      method: string;
      score: string;
    };
  };
};

/** Models used per distinct tuple with their call counts, and the config hashes and values. */
export function ReportModels({ models, config, memberNames, labels }: ReportModelsProps) {
  const t = labels.table;
  return (
    <>
      <ReportSection id="models" heading={labels.sectionModels}>
        <ReportTable
          columns={[t.stage, t.judge, t.prompt, t.prompt_version, t.vendor, t.model, t.temperature, t.calls]}
          rows={models.map((m) => [
            <StageCell key="s" stage={m.stage} memberNames={memberNames} />,
            m.judgeId ?? "",
            m.promptStage ?? "",
            m.promptVersion ?? "",
            m.vendor ?? "",
            m.modelId === null ? "" : `${m.modelId}${m.modelVersion === null ? "" : ` ${m.modelVersion}`}`,
            m.temperature === null ? "" : <MonoNumber key="t" value={String(m.temperature)} />,
            <MonoNumber key="c" value={m.calls} />,
          ])}
        />
      </ReportSection>
      <ReportSection id="config" heading={labels.sectionConfig}>
        <ReportTable
          columns={[t.file, t.hash]}
          rows={Object.entries(config.hashes).map(([file, hash]) => [file, <code key="h">{hash}</code>])}
        />
        <ReportTable
          columns={[t.file, t.method, t.score]}
          rows={config.values.map((v) => [v.file, v.key, <MonoNumber key="v" value={JSON.stringify(v.value)} />])}
        />
      </ReportSection>
    </>
  );
}
