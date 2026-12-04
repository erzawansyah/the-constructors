---
slug: researchers
title: Methods for researchers
nav_label: For researchers
description: The method behind each stage, the settings in use, and what each result can and cannot support.
order: 2
---

# Methods for researchers

Each stage follows a published procedure where one exists. Every threshold below is read from the app's settings when this
site is built, and every run report records the settings version it used.

<Figure id="F-06" src="/docs/f06-report-models-config.png" ratio="16:10"
  alt="The 'Models used' and 'Configuration versions' sections of a run report, listing each stage's model, temperature, prompt version and the hash of each settings file."
  caption="Each report records the models, prompt versions and settings it ran with." />

<a id="method-interview"></a>

## Interview

The Interviewer is an agent loop. After each answer, one closed-choice decision per checklist item judges whether that
item is known: construct definition, target population, intended dimensions, time frame and context of use. The
interview ends when all are known; the run stops if they are still unclear after
{procedure:interview.max_iterations} questions. The completed checklist is the brief every later stage reads.

A clinical-construct check runs before the questions. Researchers may proceed after a warning. Organisations are
offered a nearby non-clinical construct.

<a id="method-literature"></a>

## Literature research

An agent loop with search tools for OpenAlex, Crossref and Semantic Scholar, bounded by
{procedure:literature.max_iterations} model requests. It produces:

- a construct framework: definition, dimensions and indicators;
- a list of published scales that may measure the same construct;
- neighbouring constructs, used when items are written.

The definition and each dimension need at least {procedure:literature.min_citations_per_decision} distinct cited works;
works with the same DOI count once. Each DOI is labelled "found in Crossref", "not verified" or "no DOI". License
status starts as unknown, and items from scales with an unknown or closed license are never used verbatim.

Ambiguous theory choices become questions for researchers, at most {procedure:literature.max_theory_questions} per run.
For organisations the committee decides and records why. The framework is revised after these choices.

<a id="method-items"></a>

## Item writing

Items are generated per indicator, one indicator per item, from the locked framework, the neighbouring constructs, the
target population and the response format, a {derived:response_points}-point agreement scale.

- The reference length is {procedure:item_generation.target_items_per_dimension} items per dimension. It is a
  reference, not a quota.
- The pool is {procedure:item_generation.pool_multiplier} times the reference length, capped at
  {procedure:item_generation.max_pool_size} items.
- Earlier items are fed back with an instruction not to repeat or paraphrase them.
- All items are keyed in one direction.
- Each item records its indicator, its non-content feature (behaviour, feeling, cognition, preference or
  self-belief) and its context (global or specific).

<a id="method-language"></a>

## Language review

The pool is judged on {derived:active_flag_count} closed-choice flags, one flag per decision, never all rules in one
prompt. Most flags are checked on each item; a few look across a whole dimension or the whole scale, such as repeated
surface wording within a dimension or a mix of item directions across the scale. The judge quotes the part of the text
that triggered a flag.

- {derived:defect_flag_count} flags are defects that send the item back or remove it: double-barreled, more than one
  negation, unclear reference, jargon, wording that may disadvantage a group, and a mismatch with the answer scale.
- The other flags are attributes. They are recorded and shown, and they break ties when items are selected.
- An uncertain defect judgement keeps the item and records the flag.
- Similarity to published items is not checked in this version.

<a id="method-panel"></a>

## LLM content screening

{derived:judge_count} judges from different vendors rate each item's relevance to its indicator on the 4-point
relevance scale of Polit and Beck (2006). "Quite relevant" and "Highly relevant" count as relevant. An "Uncertain"
rating is stored as Uncertain and counted as not relevant; it is never changed into another rating.

- **I-CVI** = a / n, where a is the number of judges rating the item relevant and n the number of judges
  (Polit & Beck, 2006). An item needs I-CVI ≥ {procedure:content_panel.i_cvi_threshold}.
- **Modified kappa k\*** = (I-CVI − Pc) / (1 − Pc), with chance agreement Pc = [n! / (a!(n − a)!)] × 0.5ⁿ
  (Polit, Beck & Owen, 2007; see Almanasreh et al., 2019). An item needs
  k\* > {procedure:content_panel.kappa_star_threshold}, the band Polit and colleagues label excellent.
- **S-CVI/Ave** is the mean I-CVI of the items still active. It is reported against
  {procedure:content_panel.s_cvi_ave_threshold}, the level Polit and Beck (2006) recommend.
- With {derived:judge_count} judges the attainable I-CVI values are {derived:attainable_i_cvi}, so the item threshold
  requires every judge to agree. This matches the older advice that with five or fewer judges all must agree (Lynn,
  1986, as cited in Polit & Beck, 2006).
- Items that fail are revised for up to {procedure:content_panel.max_revision_rounds} rounds. Earlier versions are
  kept, because a suggested revision can make an item worse.
- A dimension with fewer than {procedure:content_panel.min_items_per_dimension} usable items triggers a question for
  researchers, or automatic rewriting for organisations.
- Aiken's V is not used. Hinkin–Tracey definitional correspondence (c) and distinctiveness (d) are not computed in this
  version.

The judges are language models, not a panel of human experts. They share training data and can share blind spots, and
one of them uses the same model as the item writer. Read the results as a screen that removes weak items, not as
evidence about the construct.

<Figure id="F-07" src="/docs/f07-report-panel.png" ratio="16:10"
  alt="The LLM content screening table of a run report: one row per item with I-CVI, k*, number of judges, number agreeing, uncertain ratings and verdict."
  caption="Every item's panel result, with the threshold it was held to." />

<a id="method-structural"></a>

## Structural semantic screening

Follows the AI-GENIE approach (Russell-Lasalandra, Christensen & Golino, 2024) and runs in an R service with EGAnet.

1. Each item text is embedded with {model:embedding.model}.
2. **Unique Variable Analysis (UVA)** removes redundant items. When a pair's weighted topological overlap (wTO) reaches
   {procedure:structural_screening.wto_threshold}, one item of the pair is removed, repeating until no pair is
   redundant (Christensen, Garrido & Golino, 2023). {procedure:structural_screening.wto_threshold} is the standard
   cut-off from that work; AI-GENIE lowered it to 0.20 because the standard value missed items worded almost
   identically.
3. **Bootstrap EGA (bootEGA)** (Christensen & Golino, 2021) removes items whose stability is below
   {procedure:structural_screening.stability_threshold}, repeating until every remaining item is stable. Settings:
   {procedure:structural_screening.boot_iterations} {procedure:structural_screening.bootstrap_type} iterations, seed
   {procedure:structural_screening.random_seed}, {procedure:structural_screening.network_method} network,
   {procedure:structural_screening.community_algorithm} communities.
4. **Normalised mutual information (NMI)** compares the detected communities with the intended dimensions, before and
   after screening. A drop in NMI is reported, not tuned away.
5. Surviving items are ranked within each dimension by I-CVI, then k\*, then stability, then the number of attribute
   flags. The top {procedure:item_generation.target_items_per_dimension} per dimension are selected; the rest are kept
   as reserve items.

The network is built from text similarity, not from response data, so it says nothing about how people will answer.
AI-GENIE compares TMFG and glasso networks and keeps the one with the higher NMI; this service runs one network
method. The AI-GENIE paper used 100 bootstrap samples and its R package defaults to 500; this app
uses {procedure:structural_screening.boot_iterations}.

<Figure id="F-08" src="/docs/f08-report-structural.png" ratio="16:10"
  alt="The structural semantic screening section of a run report: items removed by UVA with their partner item and wTO, items removed by bootEGA with their stability, and NMI before and after."
  caption="Each removed item names its reason: a redundant partner and its wTO, or a stability score." />

<a id="method-rehearsal"></a>

## Technical rehearsal (smoke test)

Runs on the selected items only.

1. Personas are sampled by code: {procedure:simulation.persona_multiplier} per selected item. Latent traits are drawn
   from a normal distribution (mean {procedure:simulation.latent_trait_mean},
   SD {procedure:simulation.latent_trait_sd}) with a planted factor correlation
   of {procedure:simulation.latent_factor_correlation}.
2. Each persona's position on each dimension becomes one of three band descriptions, cut at
   {procedure:simulation.band_cut_low} and {procedure:simulation.band_cut_high} SD, placed after the dimension's
   definition.
3. One language-model call per persona answers all items on the response scale.
4. A confirmatory factor analysis with the WLSMV estimator for ordinal data (lavaan) runs on the simulated answers,
   through the same code path that will analyse real answers.
5. A recovery check reports whether every loading is positive and how far the estimated factor correlations are from
   the planted value. No fit index is used as a pass or fail verdict.

The rehearsal passes when the model converges. Passing shows that the analysis code runs end to end on data with a
known answer. It is not evidence about the items.

Because each persona is described by the very dimension the items were written for, the simulated answers are far more
consistent than real ones. In our own test run every loading was close to 1.0, and one standardised loading was
slightly above 1 (a Heywood case). Read rehearsal numbers as a check of the pipeline, never as fit of the scale.

<Figure id="F-09" src="/docs/f09-report-rehearsal.png" ratio="16:10"
  alt="The technical rehearsal section of a run report: the label 'technical rehearsal (smoke test) — not validation', convergence status, loadings per item, and planted versus estimated factor correlation."
  caption="The rehearsal checks the analysis path. Its label says what it is not." />

<a id="method-report"></a>

## Report

Assembled by code from stored results. It contains:

- the draft scale, the construct framework and its citations, and the published scales found;
- every dropped item with its stage, reason, metric value, threshold and settings hash;
- the panel table, the structural results and the rehearsal output;
- the decision log and the questions asked, with your answers;
- the models, temperatures and prompt versions used;
- every edit made after screening.

AI-written and edited items are labelled. Language-model outputs are not deterministic, so a second run of the same
request can give a different draft. The report can be printed or downloaded as JSON.

<Figure id="F-10" src="/docs/f10-report-dropped.png" ratio="16:10"
  alt="The dropped items section of a run report: each row shows the item, the stage that dropped it, the reason, the metric value and the threshold."
  caption="No item disappears without a stage, a reason and a number." />

<a id="references"></a>

## References

- Almanasreh, E., Moles, R., & Chen, T. F. (2019). Evaluation of methods used for estimating content validity.
  *Research in Social and Administrative Pharmacy, 15*(2), 214–221. https://doi.org/10.1016/j.sapharm.2018.03.066
- American Educational Research Association, American Psychological Association, & National Council on Measurement
  in Education. (2014). *Standards for educational and psychological testing*. American Educational Research
  Association.
- Boateng, G. O., Neilands, T. B., Frongillo, E. A., Melgar-Quiñonez, H. R., & Young, S. L. (2018). Best practices for
  developing and validating scales for health, social, and behavioral research: A primer. *Frontiers in Public
  Health, 6*, 149. https://doi.org/10.3389/fpubh.2018.00149
- Brown, T. A. (2015). *Confirmatory factor analysis for applied research* (2nd ed.). The Guilford Press.
- Christensen, A. P., Garrido, L. E., & Golino, H. (2023). Unique variable analysis: A network psychometrics method to
  detect local dependence. *Multivariate Behavioral Research, 58*(6), 1165–1182.
  https://doi.org/10.1080/00273171.2023.2194606
- Christensen, A. P., & Golino, H. (2021). Estimating the stability of psychological dimensions via bootstrap
  exploratory graph analysis: A Monte Carlo simulation and tutorial. *Psych, 3*(3), 479–500.
  https://doi.org/10.3390/psych3030032
- Clark, L. A., & Watson, D. (2019). Constructing validity: New developments in creating objective measuring
  instruments. *Psychological Assessment, 31*(12), 1412–1427. https://doi.org/10.1037/pas0000626
- DeVellis, R. F., & Thorpe, C. T. (2022). *Scale development: Theory and applications* (5th ed.). SAGE.
- Haynes, S. N., Richard, D. C. S., & Kubany, E. S. (1995). Content validity in psychological assessment: A functional
  approach to concepts and methods. *Psychological Assessment, 7*(3), 238–247.
  https://doi.org/10.1037/1040-3590.7.3.238
- Kline, R. B. (2023). *Principles and practice of structural equation modeling* (5th ed.). The Guilford Press.
- Polit, D. F., & Beck, C. T. (2006). The content validity index: Are you sure you know what's being reported? Critique
  and recommendations. *Research in Nursing & Health, 29*(5), 489–497. https://doi.org/10.1002/nur.20147
- Polit, D. F., Beck, C. T., & Owen, S. V. (2007). Is the CVI an acceptable indicator of content validity? Appraisal
  and recommendations. *Research in Nursing & Health, 30*(4), 459–467.
- Russell-Lasalandra, L. L., Christensen, A. P., & Golino, H. (2024). *Generative psychometrics via AI-GENIE: Automatic
  item generation with network-integrated evaluation* [Preprint]. PsyArXiv. https://doi.org/10.31234/osf.io/fgbj4
