package api_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/getkin/kin-openapi/openapi3"
	"github.com/google/uuid"

	"github.com/KOCEAN33/savetab/apps/server/internal/api"
)

// validBodies holds a body the contract accepts for each operation that takes one, by
// operationId.
func validBodies() map[string]any {
	return map[string]any{
		"pushOps":           map[string]any{"ops": []opIn{{uuid.NewString(), []byte("x")}}},
		"putSnapshot":       api.Snapshot{Seq: 1, Data: []byte("s")},
		"createShare":       map[string]any{"id": uuid.NewString(), "data": []byte("x")},
		"putAccountKey":     firstAccountKey(sealedBytes(32, 'x'), 'x'),
		"proveDeviceKey":    api.KeyProof{Generation: 1, Proof: sealedBytes(32, 'x')},
		"putAccountKeyWrap": api.PutWrapRequest{Generation: 1, Data: sealedBytes(65, 'x')},
		"resetAccountKey":   resetBody(2, 1, sealedBytes(32, 'x'), 'x', "s"),
	}
}

// accessOf is the x-savetab-access an operation of the contract declares.
func accessOf(op *openapi3.Operation) string {
	v, _ := op.Extensions["x-savetab-access"].(string)
	return v
}

// operationName is an operation's operationId as the contract writes it, which the embedded
// contract capitalizes.
func operationName(op *openapi3.Operation) string {
	return strings.ToLower(op.OperationID[:1]) + op.OperationID[1:]
}

// specCopy is a fresh copy of the contract, which a test may change.
func specCopy(t *testing.T) *openapi3.T {
	t.Helper()
	spec, err := api.GetSpec()
	if err != nil {
		t.Fatal(err)
	}
	return spec
}

func TestAuthenticateRefusesAContractWhoseOperationDeclaresNoAccess(t *testing.T) {
	t.Parallel()
	if _, err := api.Authenticate(nil, specCopy(t), nil); err != nil {
		t.Fatalf("the contract: %v, want every operation to declare its access", err)
	}
	for name, change := range map[string]func(*openapi3.T){
		"no x-savetab-access": func(spec *openapi3.T) {
			delete(spec.Paths.Value("/v2/ops").Post.Extensions, "x-savetab-access")
		},
		"an unknown x-savetab-access": func(spec *openapi3.T) {
			spec.Paths.Value("/v2/ops").Post.Extensions["x-savetab-access"] = "admin"
		},
		"open on an operation that takes a token": func(spec *openapi3.T) {
			spec.Paths.Value("/v2/ops").Post.Extensions["x-savetab-access"] = "open"
		},
		"keyed on an operation without a token": func(spec *openapi3.T) {
			spec.Paths.Value("/v2/tokens").Post.Extensions["x-savetab-access"] = "keyed"
		},
	} {
		spec := specCopy(t)
		change(spec)
		if _, err := api.Authenticate(nil, spec, nil); err == nil {
			t.Errorf("%s: no error, want the contract refused", name)
		}
	}
}

// The plan's access table, which the contract must declare.
func TestEachOperationDeclaresTheAccessThePlanGivesIt(t *testing.T) {
	t.Parallel()
	want := map[string]string{
		"startAuthorization": "open", "finishAuthorization": "open", "createTokens": "open",
		"getShare": "open", "viewShare": "open",
		"getAccountKey": "signed-in", "putAccountKey": "signed-in", "proveDeviceKey": "signed-in",
		"listDevices": "signed-in", "deleteDevice": "signed-in",
		"pushOps": "keyed", "listOps": "keyed", "getSnapshot": "keyed", "putSnapshot": "keyed",
		"putAccountKeyWrap": "keyed", "resetAccountKey": "keyed", "createShare": "keyed", "deleteShare": "keyed",
	}
	seen := 0
	for _, item := range specCopy(t).Paths.Map() {
		for _, op := range item.Operations() {
			seen++
			if got, ok := want[operationName(op)]; !ok || accessOf(op) != got {
				t.Errorf("%s declares access %q, want %q", operationName(op), accessOf(op), got)
			}
		}
	}
	if seen != len(want) {
		t.Errorf("the contract has %d operations, want the %d of the plan", seen, len(want))
	}
}

func TestSignedInOperationsServeADeviceThatIsNotKeyed(t *testing.T) {
	t.Parallel()
	s := newServer(t)
	owner := newMember(t, s)
	d := owner.anotherSignedIn(t, s, "not keyed")
	wantStatus(t, "read the account key", call(t, s, "GET", "/v2/account-key", d.access, nil), http.StatusOK)
	wantStatus(t, "list devices", call(t, s, "GET", "/v2/devices", d.access, nil), http.StatusOK)
	wantStatus(t, "delete itself", call(t, s, "DELETE", "/v2/devices/"+d.device, d.access, nil), http.StatusNoContent)
	wantProblem(t, "its token after", call(t, s, "GET", "/v2/devices", d.access, nil), http.StatusUnauthorized)
}

func TestKeyedOperationsRefuseASignedInDeviceThatIsNotKeyed(t *testing.T) {
	t.Parallel()
	s := newServer(t)
	owner := newMember(t, s)
	share := uuid.NewString()
	must(t, "create a share", createShare(t, s, owner, share, []byte("x")), http.StatusCreated)
	pushMany(t, s, owner, 1)
	d := owner.anotherSignedIn(t, s, "not keyed")
	bodies := validBodies()

	tested := 0
	for path, item := range specCopy(t).Paths.Map() {
		for method, op := range item.Operations() {
			if accessOf(op) != "keyed" {
				continue
			}
			tested++
			target := strings.ReplaceAll(strings.ReplaceAll(path, "{share_id}", share), "{kind}", "recovery")
			var body any
			if op.RequestBody != nil {
				var ok bool
				if body, ok = bodies[operationName(op)]; !ok {
					t.Fatalf("no valid body for %s", op.OperationID)
				}
			}
			wantProblemOf(t, method+" "+target, call(t, s, method, target, d.access, body), http.StatusForbidden, "key-generation")
		}
	}
	if tested == 0 {
		t.Fatal("no operation of the contract is keyed")
	}
	wantProblemOf(t, "delete another device", call(t, s, "DELETE", "/v2/devices/"+owner.device, d.access, nil), http.StatusForbidden, "key-generation")

	if got := listOps(t, s, owner, "").Ops; len(got) != 1 {
		t.Errorf("after refused requests listed %d ops, want the 1 pushed", len(got))
	}
	if got := readAccountKey(t, s, owner); got.Generation != 1 {
		t.Errorf("after refused requests read generation %d, want 1", got.Generation)
	}
	wantProblem(t, "the snapshot after a refused put", call(t, s, "GET", "/v2/snapshot", owner.access, nil), http.StatusNotFound)
	wantStatus(t, "the share after a refused delete", call(t, s, "GET", "/v2/shares/"+share, "", nil), http.StatusOK)
	if got := listDevicePage(t, s, owner, "").Devices; len(got) != 2 {
		t.Errorf("after a refused delete listed %d devices, want 2", len(got))
	}
}

func TestKeyedOperationsRefuseADeviceOfAUserWithoutAKey(t *testing.T) {
	t.Parallel()
	s := newServer(t)
	m := newSignedIn(t, s)
	wantProblemOf(t, "push", pushOps(t, s, m, opIn{uuid.NewString(), []byte("x")}), http.StatusForbidden, "key-generation")
	wantProblemOf(t, "put a snapshot", putSnapshot(t, s, m, 1, "s"), http.StatusForbidden, "key-generation")
}
