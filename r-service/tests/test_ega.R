# tests/test_ega.R
# /ega pipeline against the recorded fixture (Requirements 3.14, 3.17, 3.20,
# 6.2, 6.3, 6.4, 6.13, 7.10, 7.11). Fixture values are TEST ONLY.
# Run via `Rscript tests/run_all.R` (helpers.R is sourced by the runner), or
# source helpers.R first when running this file directly from r-service/.

if (!exists("assert_true", mode = "function")) {
  source(file.path(if (dir.exists("tests")) "tests" else "r-service/tests", "helpers.R"))
  reset_test_state()
}

local({
  service_dir <- if (file.exists(file.path("ega", "pipeline.R"))) "." else "r-service"
  if (!file.exists(file.path(service_dir, "ega", "pipeline.R"))) {
    stop("test_ega.R: run from r-service/ (or the repo root)", call. = FALSE)
  }
  fixture_dir <- file.path(service_dir, "tests", "fixtures")

  # Same order as api.R / generate_fixtures.R.
  for (f in c("utils/conditions.R", "logging/logger.R", "config/loader.R",
              "validation/request_validator.R", "ega/nmi.R", "ega/uva.R",
              "ega/bootega.R", "ega/pipeline.R")) {
    source(file.path(service_dir, f), local = FALSE)
  }

  input_text <- paste(readLines(file.path(fixture_dir, "ega_input.json"), warn = FALSE),
                      collapse = "\n")
  expected <- jsonlite::fromJSON(file.path(fixture_dir, "ega_expected.json"),
                                 simplifyVector = FALSE)
  expected_uva <- as.character(unlist(expected$removed_uva))
  expected_boot <- as.character(unlist(expected$removed_bootega))

  # Parse the request the way the service does, fresh for each run.
  run_once <- function() execute_ega_pipeline(parse_json_body(input_text))
  item_ids <- as.character(unlist(parse_json_body(input_text)$item_ids))

  result <- run_once()
  uva_removed <- as.character(unlist(result$uva$removed_items))
  boot_removed <- as.character(unlist(result$bootega$removed_items))

  cat(sprintf("UVA removed:      %s\n", paste(uva_removed, collapse = ", ")))
  cat(sprintf("bootEGA removed:  %s\n", paste(boot_removed, collapse = ", ")))
  cat(sprintf("NMI initial:      %.15g\n", result$nmi$initial))
  cat(sprintf("NMI final:        %.15g\n", result$nmi$final))

  # Planted near-duplicate pair: exactly one of the two is removed.
  removed_from_pair <- intersect(uva_removed, c("item_003", "item_004"))
  assert_true(length(removed_from_pair) == 1,
              "UVA removes exactly one of item_003 / item_004")

  assert_true(identical(result$uva$last_pass_discarded, FALSE),
              "uva$last_pass_discarded is FALSE on the planted fixture")
  # (c) Regression: run_uva_loop on the planted fixture, flag false.
  local({
    parsed <- parse_json_body(input_text)
    d <- t(parsed$embeddings)
    colnames(d) <- parsed$item_ids
    loop <- run_uva_loop(d, parsed$config)
    assert_true(length(intersect(loop$removed_items, c("item_003", "item_004"))) == 1,
                "run_uva_loop removes exactly one of item_003 / item_004")
    assert_true(identical(loop$last_pass_discarded, FALSE),
                "run_uva_loop flag is FALSE on the planted fixture")
    assert_true(setequal(loop$removed_items, uva_removed),
                "run_uva_loop removed items equal the pipeline's UVA removals")
  })
  # Structural screening should not worsen agreement with intended structure.
  assert_true(result$nmi$final >= result$nmi$initial,
              "NMI final >= NMI initial")

  # UVA score entries.
  wto_scores <- result$uva$removed_wto_scores
  for (id in uva_removed) {
    entry <- wto_scores[[id]]
    assert_true(!is.null(entry), paste("UVA score entry exists for", id))
    if (is.null(entry)) next
    assert_true(is.character(entry$redundant_with) && length(entry$redundant_with) == 1L &&
                  entry$redundant_with %in% item_ids && entry$redundant_with != id,
                paste("UVA redundant_with is another valid item ID for", id))
    assert_true(is.numeric(entry$wto) && length(entry$wto) == 1L,
                paste("UVA wto is numeric for", id))
    cat(sprintf("UVA %s: redundant_with=%s wto=%.15g\n", id,
                entry$redundant_with, entry$wto))
  }

  # bootEGA score entries.
  stab_scores <- result$bootega$removed_stability_scores
  for (id in boot_removed) {
    assert_true(!is.null(stab_scores[[id]]),
                paste("bootEGA stability entry exists for", id))
    if (!is.null(stab_scores[[id]])) {
      cat(sprintf("bootEGA %s: stability=%s\n", id, format(stab_scores[[id]], digits = 15)))
    }
  }

  # Reproducibility against the recorded file.
  assert_set_equal(expected_uva, uva_removed, "UVA removed set matches recorded fixture")
  assert_set_equal(expected_boot, boot_removed, "bootEGA removed set matches recorded fixture")
  assert_near(expected$nmi_initial, result$nmi$initial, 0.001, "NMI initial matches recorded fixture")
  assert_near(expected$nmi_final, result$nmi$final, 0.001, "NMI final matches recorded fixture")

  # Repeat-request reproducibility.
  second <- run_once()
  assert_set_equal(uva_removed, as.character(unlist(second$uva$removed_items)),
                   "repeat: UVA removed set equal")
  assert_set_equal(boot_removed, as.character(unlist(second$bootega$removed_items)),
                   "repeat: bootEGA removed set equal")
  assert_near(result$nmi$initial, second$nmi$initial, 0.001, "repeat: NMI initial equal")
  assert_near(result$nmi$final, second$nmi$final, 0.001, "repeat: NMI final equal")
})
# ---- bootstrap_type "parametric" (TEST ONLY) ---------------------------------
# The recorded fixture uses "resampling". The first live run (2026-12-04)
# asked for "parametric", a path that had never run in the service. Same
# fixture data and TEST ONLY config, only bootstrap_type changed. No recorded
# expected values: the checks are structural, plus a repeat-request check.
local({
  service_dir <- if (file.exists(file.path("ega", "pipeline.R"))) "." else "r-service"
  input_text <- paste(readLines(file.path(service_dir, "tests", "fixtures", "ega_input.json"),
                                warn = FALSE), collapse = "\n")
  run_parametric <- function() {
    body <- parse_json_body(input_text)
    body$config$bootstrap_type <- "parametric"  # TEST ONLY
    suppressWarnings(execute_ega_pipeline(body))
  }
  item_ids <- as.character(unlist(parse_json_body(input_text)$item_ids))
  res <- tryCatch(run_parametric(), error = function(e) e)
  assert_true(!inherits(res, "error"),
              paste("parametric pipeline runs:", if (inherits(res, "error")) conditionMessage(res) else ""))
  if (inherits(res, "error")) return(invisible(NULL))
  assert_true(identical(res$status, "success"), "parametric: status success")
  retained <- as.character(unlist(res$retained_items))
  removed <- c(as.character(unlist(res$uva$removed_items)),
               as.character(unlist(res$bootega$removed_items)))
  assert_true(length(retained) > 0L && all(retained %in% item_ids),
              "parametric: retained items are request item IDs")
  assert_set_equal(item_ids, c(retained, removed),
                   "parametric: retained plus removed equals the request items")
  assert_true(is.numeric(res$nmi$initial) && is.finite(res$nmi$initial) &&
                is.numeric(res$nmi$final) && is.finite(res$nmi$final),
              "parametric: NMI values are finite numbers")
  assert_true(all(unlist(res$bootega$stability_per_item) >= 0 &
                    unlist(res$bootega$stability_per_item) <= 1),
              "parametric: stability_per_item within 0..1")
  second <- run_parametric()
  assert_set_equal(retained, as.character(unlist(second$retained_items)),
                   "parametric repeat: retained set equal")
  assert_near(res$nmi$final, second$nmi$final, 0.001, "parametric repeat: NMI final equal")
})
# ---- stage context on 500 errors ----------------------------------------------
local({
  msg <- tryCatch(.ega_stage("UVA", 12L, stop("boom", call. = FALSE)),
                  error = function(e) conditionMessage(e))
  assert_equal("/ega stage 'UVA' failed on 12 item(s): boom", msg,
               "non-validation error is rethrown with stage and item count")
  cls <- tryCatch(.ega_stage("UVA", 12L, stop(validation_error("bad input"))),
                  error = function(e) class(e))
  assert_true("validation_error" %in% cls, "validation_error passes through unchanged")
})
# ---- chained redundancy: the last UVA pass would leave 0 items ---------------
# TEST ONLY synthetic data, no recorded file: 12 items as a seeded random walk
# (item k = item k-1 + 0.8 * noise, 1536 dimensions). With seed 10, UVA goes
# 12 -> 4 -> 0 items; before the guard the next pass crashed in EGAnet
# (0-column matrix, "ensure_dimension_names"), giving HTTP 500. Through the
# route handler, the request must return success with last_pass_discarded true.
local({
  service_dir <- if (file.exists(file.path("ega", "pipeline.R"))) "." else "r-service"
  if (!exists("make_handler", mode = "function")) {
    source(file.path(service_dir, "api.R"), local = FALSE)
  }
  set.seed(10)  # TEST ONLY
  n <- 12L
  m <- matrix(0, n, 1536L)
  m[1, ] <- stats::rnorm(ncol(m))
  for (k in 2:n) m[k, ] <- m[k - 1, ] + 0.8 * stats::rnorm(ncol(m))
  ids <- sprintf("item_%03d", seq_len(n))
  body <- list(
    embeddings = m, item_ids = ids, intended_dimensions = rep(0:1, each = 6L),
    config = list(wto_threshold = 0.25, stability_threshold = 0.75,    # TEST ONLY
                  boot_iterations = 10, network_method = "glasso",     # TEST ONLY
                  community_algorithm = "walktrap", random_seed = 1,   # TEST ONLY
                  uva_method = "mbr", bootstrap_type = "resampling")   # TEST ONLY
  )
  text <- as.character(jsonlite::toJSON(body, auto_unbox = TRUE, digits = NA))
  res <- new.env()
  res$status <- NA_integer_
  out <- make_handler("ega", execute_ega_pipeline)(list(postBody = text), res)
  assert_equal(200L, res$status, "chained redundancy: HTTP 200, not 500")
  assert_equal("success", out$status, "chained redundancy: status success")
  if (!identical(out$status, "success")) return(invisible(NULL))
  assert_true(identical(out$uva$last_pass_discarded, TRUE),
              "chained redundancy: uva$last_pass_discarded is TRUE")
  retained <- as.character(unlist(out$retained_items))
  removed <- c(as.character(unlist(out$uva$removed_items)),
               as.character(unlist(out$bootega$removed_items)))
  assert_set_equal(ids, c(retained, removed), "chained redundancy: retained plus removed equals the request items")
  assert_true(length(retained) >= 1L, "chained redundancy: the discarded pass kept at least one item")
  cat(sprintf("chained: UVA removed %d, retained %d, flag %s, NMI %s -> %s\n",
              length(as.character(unlist(out$uva$removed_items))), length(retained),
              out$uva$last_pass_discarded, format(out$nmi$initial, digits = 6),
              format(out$nmi$final, digits = 6)))
  serialized <- as.character(jsonlite::toJSON(out, auto_unbox = TRUE, na = "null", digits = NA))
  assert_true(grepl("\"last_pass_discarded\":true", serialized, fixed = TRUE),
              "chained redundancy: flag serializes as JSON true")
})
