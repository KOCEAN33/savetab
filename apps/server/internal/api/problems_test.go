package api_test

import (
	"bytes"
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/google/uuid"
)

// fillPath puts a fresh uuid in each path parameter of a contract path.
func fillPath(path string) string {
	for {
		start := strings.Index(path, "{")
		if start < 0 {
			return path
		}
		end := strings.Index(path, "}")
		path = path[:start] + uuid.NewString() + path[end+1:]
	}
}

func TestMalformedJSONIsAnInvalidProblemListingItsErrors(t *testing.T) {
	t.Parallel()
	s := newServer(t)
	m := newMember(t, s)
	for name, c := range map[string]struct{ method, path, token, body string }{
		"POST /v2/ops":        {"POST", "/v2/ops", m.access, `{"ops": [`},
		"PUT /v2/account-key": {"PUT", "/v2/account-key", m.access, "not json"},
		"POST /v2/tokens":     {"POST", "/v2/tokens", "", "{"},
	} {
		p := wantProblem(t, name, call(t, s, c.method, c.path, c.token, []byte(c.body)), http.StatusBadRequest)
		if p.Errors == nil || len(*p.Errors) == 0 {
			t.Errorf("%s: problem without errors, want each failure listed", name)
			continue
		}
		for i, e := range *p.Errors {
			if e.Detail == "" {
				t.Errorf("%s: errors[%d] has no detail", name, i)
			}
		}
	}
}

func TestUnknownRouteUnderV2IsANotFoundProblem(t *testing.T) {
	t.Parallel()
	s := newServer(t)
	m := newMember(t, s)
	for _, path := range []string{"/v2/nope", "/v2/ops/extra", "/v2/"} {
		wantProblem(t, "GET "+path, call(t, s, "GET", path, m.access, nil), http.StatusNotFound)
	}
}

func TestWrongMethodOnAKnownPathIsAMethodNotAllowedProblem(t *testing.T) {
	t.Parallel()
	s := newServer(t)
	m := newMember(t, s)
	for _, route := range []string{"DELETE /v2/ops", "POST /v2/account-key", "PUT /v2/devices", "GET /v2/tokens", "POST /v2/shares/" + uuid.NewString()} {
		method, path, _ := strings.Cut(route, " ")
		wantProblem(t, route, call(t, s, method, path, m.access, nil), http.StatusMethodNotAllowed)
	}
}

func TestBodyOneByteOverItsOperationsLimitIsAContentTooLargeProblem(t *testing.T) {
	t.Parallel()
	s := newServer(t)
	doc, err := contract()
	if err != nil {
		t.Fatal(err)
	}
	m := newMember(t, s)
	tested := 0
	for path, item := range doc.Paths.Map() {
		for method, op := range item.Operations() {
			limit, ok := bodyLimit(t, op)
			if !ok {
				continue
			}
			tested++
			r := call(t, s, method, fillPath(path), m.access, padTo(t, map[string]any{}, limit+1))
			wantProblem(t, method+" "+path+" with a body of its limit plus one byte", r, http.StatusRequestEntityTooLarge)
		}
	}
	if tested == 0 {
		t.Fatal("no operation of the contract has x-body-limit-bytes")
	}
}

func TestBodyExactlyAtItsLimitIsNotRefusedForItsSize(t *testing.T) {
	t.Parallel()
	s := newServer(t)
	doc, err := contract()
	if err != nil {
		t.Fatal(err)
	}
	keyLimit, ok := bodyLimit(t, doc.Paths.Value("/v2/account-key").Put)
	if !ok {
		t.Fatal("PUT /v2/account-key has no x-body-limit-bytes")
	}
	tokensLimit, ok := bodyLimit(t, doc.Paths.Value("/v2/tokens").Post)
	if !ok {
		t.Fatal("POST /v2/tokens has no x-body-limit-bytes")
	}

	m := newSignedIn(t, s)
	key := firstAccountKey(sealedBytes(32, 'p'), 'a')
	key.Wraps[1].Data = sealedBytes(1024, 'k')
	wantStatus(t, "a valid account key padded to the limit", putAccountKey(t, s, m, padTo(t, key, keyLimit)), http.StatusNoContent)
	if got := readAccountKey(t, s, m).Wraps; len(got) != 2 || len(got[1].Data) != 1024 {
		t.Errorf("read wraps %+v, want the recovery wrap of 1024 bytes stored", got)
	}
	wantProblem(t, "a token request without its refresh_token padded to the limit",
		call(t, s, "POST", "/v2/tokens", "", padTo(t, map[string]any{"grant_type": "refresh_token"}, tokensLimit)), http.StatusBadRequest)
}

func TestBearerOperationsRefuseAMissingGarbageExpiredOrRefreshToken(t *testing.T) {
	t.Parallel()
	s := newServer(t)
	doc, err := contract()
	if err != nil {
		t.Fatal(err)
	}
	m := newMember(t, s)
	bodies := validBodies()
	tokens := map[string]string{
		"no token":             "",
		"garbage token":        "garbage",
		"expired access token": staleAccessToken(t, s, m.device),
		"refresh token":        m.refresh,
	}
	tested := 0
	for path, item := range doc.Paths.Map() {
		for method, op := range item.Operations() {
			if op.Security != nil {
				continue
			}
			var body any
			if op.RequestBody != nil {
				var ok bool
				if body, ok = bodies[operationName(op)]; !ok {
					t.Fatalf("no valid body for %s", op.OperationID)
				}
			}
			tested++
			for name, token := range tokens {
				wantProblem(t, name+", "+method+" "+path, call(t, s, method, fillPath(path), token, body), http.StatusUnauthorized)
			}
		}
	}
	if tested == 0 {
		t.Fatal("no operation of the contract takes a bearer token")
	}
	if got := listOps(t, s, m, "").Ops; len(got) != 0 {
		t.Errorf("refused pushes stored %d ops", len(got))
	}
	if got := readAccountKey(t, s, m); got.Generation != 1 || !bytes.Equal(got.Wraps[0].Data, wrapPair('a')[0].Data) {
		t.Errorf("after refused requests the account key is %+v, want generation 1 as newMember stored it", got)
	}
	wantProblem(t, "the snapshot after refused stores", call(t, s, "GET", "/v2/snapshot", m.access, nil), http.StatusNotFound)
}

func TestEveryTimeIsAnRFC3339StringInUTC(t *testing.T) {
	t.Parallel()
	s := newServer(t)
	m := newMember(t, s)
	type times map[string]json.RawMessage
	check := func(what string, r reply, keys ...string) {
		t.Helper()
		var v times
		if err := json.Unmarshal(r.body, &v); err != nil {
			t.Fatalf("%s: %s: %v", what, r, err)
		}
		for _, k := range keys {
			var s string
			if err := json.Unmarshal(v[k], &s); err != nil || !isUTC(s) {
				t.Errorf("%s: %s = %s, want an RFC 3339 string in UTC", what, k, v[k])
			}
		}
	}
	first := func(what string, r reply, list string) reply {
		t.Helper()
		var v map[string]json.RawMessage
		var items []json.RawMessage
		if err := json.Unmarshal(r.body, &v); err != nil || json.Unmarshal(v[list], &items) != nil || len(items) == 0 {
			t.Fatalf("%s: %s, want a %s item", what, r, list)
		}
		return reply{body: items[0]}
	}

	check("push", must(t, "push", pushOps(t, s, m, opIn{uuid.NewString(), []byte("x")}), http.StatusOK), "server_time")
	listed := must(t, "list ops", call(t, s, "GET", "/v2/ops", m.access, nil), http.StatusOK)
	check("list ops", listed, "server_time")
	check("listed op", first("list ops", listed, "ops"), "received_at")
	check("devices", first("list devices", must(t, "list devices", call(t, s, "GET", "/v2/devices", m.access, nil), http.StatusOK), "devices"), "created_at")
	id := uuid.NewString()
	check("create share", must(t, "create share", createShare(t, s, m, id, []byte("x")), http.StatusCreated), "expires_at")
	check("read share", must(t, "read share", call(t, s, "GET", "/v2/shares/"+id, "", nil), http.StatusOK), "expires_at")
}
