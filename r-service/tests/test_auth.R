# tests/test_auth.R
# Token auth (catalog-respondent FR-RAUTH-01 to 06, 09). Filters are called with
# mock req / res objects; the forward path goes through router$call(req), because
# plumber::forward() only works inside a request. The token below is
# TEST ONLY and is not a real secret.
# Run via `Rscript tests/run_all.R` (helpers.R is sourced by the runner).

if (!exists("assert_true", mode = "function")) {
  source(file.path(if (dir.exists("tests")) "tests" else "r-service/tests", "helpers.R"))
  reset_test_state()
}

local({
  service_dir <- if (file.exists(file.path("ega", "pipeline.R"))) "." else "r-service"
  if (!exists("make_auth_filter", mode = "function")) {
    source(file.path(service_dir, "api.R"), local = FALSE)
  }

  TOKEN <- "TEST ONLY token"

  mock_res <- function() {
    res <- new.env()
    res$status <- NA_integer_
    res$headers <- list()
    res$setHeader <- function(name, value) res$headers[[name]] <- value
    res
  }

  mock_req <- function(path = "/ega", auth = NULL) {
    req <- list(PATH_INFO = path)
    if (!is.null(auth)) req$HTTP_AUTHORIZATION <- auth
    req
  }

  rook_req <- function(path, auth = NULL, method = "GET") {
    e <- new.env()
    e$REQUEST_METHOD <- method; e$PATH_INFO <- path; e$QUERY_STRING <- ""
    e$SERVER_NAME <- "x"; e$SERVER_PORT <- "1"; e$HTTP_HOST <- "x"
    e$rook.url_scheme <- "http"; e$SCRIPT_NAME <- ""; e$CONTENT_TYPE <- ""
    e$CONTENT_LENGTH <- "0"
    if (!is.null(auth)) e$HTTP_AUTHORIZATION <- auth
    e$rook.input <- list(read_lines = function(...) character(),
                         read = function(...) raw(),
                         rewind = function() NULL)
    e
  }

  # ---- tokens_equal ----
  assert_true(tokens_equal("abc", "abc"), "tokens_equal: equal")
  assert_true(!tokens_equal("abc", "abd"), "tokens_equal: different")
  assert_true(!tokens_equal("abc", "abcd"), "tokens_equal: different length")
  assert_true(!tokens_equal("abcd", "abc"), "tokens_equal: different length, reversed")
  assert_true(!tokens_equal("", "abc"), "tokens_equal: empty vs non-empty")
  assert_true(tokens_equal("t\u00f6ken\u20ac", "t\u00f6ken\u20ac"), "tokens_equal: multibyte equal")
  assert_true(!tokens_equal("t\u00f6ken", "token"), "tokens_equal: multibyte different")

  # ---- is_authorized ----
  assert_true(!is_authorized(mock_req(), TOKEN), "is_authorized: no header")
  assert_true(!is_authorized(mock_req(auth = "Basic x"), TOKEN), "is_authorized: Basic scheme")
  assert_true(!is_authorized(mock_req(auth = "Bearer "), TOKEN), "is_authorized: empty Bearer value")
  assert_true(!is_authorized(mock_req(auth = "Bearer wrong"), TOKEN), "is_authorized: wrong token")
  assert_true(is_authorized(mock_req(auth = paste("Bearer", TOKEN)), TOKEN), "is_authorized: right token")
  assert_true(!is_authorized(mock_req(auth = paste("Bearer ", TOKEN)), TOKEN),
              "is_authorized: extra space before the token")
  assert_true(!is_authorized(mock_req(auth = paste("Bearer", TOKEN, "")), TOKEN),
              "is_authorized: extra space after the token")

  # ---- the filter ----
  auth_filter <- make_auth_filter(TOKEN)
  captured <- character(0)
  bodies <- list()
  check_rejected <- function(req, label) {
    res <- mock_res()
    out <- capture.output(
      body <- auth_filter(req, res),
      type = "output"
    )
    captured <<- c(captured, out)
    bodies[[length(bodies) + 1L]] <<- body
    assert_equal(401L, res$status, paste(label, "- status 401"))
    assert_equal("Bearer", res$headers[["WWW-Authenticate"]], paste(label, "- WWW-Authenticate"))
    assert_equal(c("status", "message", "request_id"), names(body), paste(label, "- body fields"))
    assert_equal("error", body$status, paste(label, "- body status"))
    assert_equal("Unauthorized", body$message, paste(label, "- body message"))
    assert_true(is.character(body$request_id) && nzchar(body$request_id), paste(label, "- request_id"))
  }
  check_rejected(mock_req(), "no token header")
  check_rejected(mock_req(auth = "Bearer wrong"), "wrong token")
  check_rejected(mock_req(auth = paste("Basic", TOKEN)), "non-Bearer scheme")

  all_text <- paste(c(captured, vapply(bodies, to_json, character(1))), collapse = "\n")
  assert_true(!grepl(TOKEN, all_text, fixed = TRUE), "the 401 body and output do not contain the token")

  # ---- router level: forward, /health, no token mode, CORS ----
  router <- build_router(cors = FALSE, token = TOKEN)
  open_router <- build_router(cors = FALSE, token = "")
  filter_names <- function(r) {
    vapply(r$.__enclos_env__$private$filts, function(f) f$name, character(1))
  }
  assert_true("auth" %in% filter_names(router), "build_router(token) registers the auth filter")
  assert_true(!("auth" %in% filter_names(open_router)), "build_router(token = '') registers no auth filter")

  r <- router$call(rook_req("/health"))
  assert_equal(200L, r$status, "/health with a token set and no header forwards")
  r <- router$call(rook_req("/health", auth = "Bearer wrong"))
  assert_equal(200L, r$status, "/health stays open with a wrong token")
  r <- router$call(rook_req("/nope", auth = paste("Bearer", TOKEN)))
  assert_equal(404L, r$status, "a right token forwards to the route (unknown path gives 404)")
  r <- router$call(rook_req("/nope"))
  assert_equal(401L, r$status, "no token on a route gives 401 before the route")
  r <- router$call(rook_req("/nope", auth = "Bearer wrong"))
  assert_equal(401L, r$status, "wrong token on a route gives 401")
  r <- open_router$call(rook_req("/nope"))
  assert_equal(404L, r$status, "no auth filter: an unauthenticated request is forwarded")

  cors_router <- build_router(cors = TRUE, token = TOKEN)
  r <- cors_router$call(rook_req("/ega", method = "OPTIONS"))
  assert_equal(204L, r$status, "CORS preflight answers 204 without a token")
  assert_true(grepl("Authorization", r$headers[["Access-Control-Allow-Headers"]], fixed = TRUE),
              "CORS allows the Authorization header")
})
