package api_test

import (
	"bytes"
	"fmt"
	"net/http"
	"testing"

	"github.com/google/uuid"

	"github.com/KOCEAN33/savetab/apps/server/internal/api"
)

// resetBody is a reset to generation whose snapshot is sealed for seq.
func resetBody(generation int32, seq int64, proof []byte, fill byte, snapshot string) api.ResetAccountKeyRequest {
	return api.ResetAccountKeyRequest{
		Generation: generation, Wraps: wrapPair(fill), Proof: proof,
		Snapshot: api.Snapshot{Seq: seq, Data: []byte(snapshot)},
	}
}

func resetAccountKey(t *testing.T, s *server, m member, body any) reply {
	t.Helper()
	return call(t, s, "POST", "/v2/account-key/reset", m.access, body)
}

func putWrap(t *testing.T, s *server, m member, kind string, body any) reply {
	t.Helper()
	return call(t, s, "PUT", "/v2/account-key/wraps/"+kind, m.access, body)
}

// wantWraps checks got holds want's wraps, in any order.
func wantWraps(t *testing.T, what string, got, want api.WrapPair) {
	t.Helper()
	if len(got) != len(want) {
		t.Errorf("%s: %d wraps %+v, want %d", what, len(got), got, len(want))
		return
	}
	for _, w := range want {
		found := false
		for _, g := range got {
			if g.Kind == w.Kind && bytes.Equal(g.Data, w.Data) && fmt.Sprint(g.Kdf) == fmt.Sprint(w.Kdf) {
				found = true
			}
		}
		if !found {
			t.Errorf("%s: wraps %+v lack %+v", what, got, w)
		}
	}
}

func TestFirstAccountKeyIsStoredOnceAndReadByAnotherDevice(t *testing.T) {
	t.Parallel()
	s := newServer(t)
	first := newSignedIn(t, s)
	wantProblem(t, "read before any key", call(t, s, "GET", "/v2/account-key", first.access, nil), http.StatusNotFound)

	proof := sealedBytes(32, 'p')
	wantStatus(t, "store", putAccountKey(t, s, first, firstAccountKey(proof, 'a')), http.StatusNoContent)
	second := first.anotherSignedIn(t, s, "second")
	got := readAccountKey(t, s, second)
	if got.Generation != 1 {
		t.Errorf("another device read generation %d, want 1", got.Generation)
	}
	wantWraps(t, "another device reads", got.Wraps, wrapPair('a'))

	wantProblem(t, "another device stores a second key", putAccountKey(t, s, second, firstAccountKey(sealedBytes(32, 'q'), 'b')), http.StatusConflict)
	wantProblem(t, "the first device stores again", putAccountKey(t, s, first, firstAccountKey(proof, 'b')), http.StatusConflict)
	wantWraps(t, "after refused second stores", readAccountKey(t, s, first).Wraps, wrapPair('a'))
	wantProblemOf(t, "the second key's proof", proveKey(t, s, second, 1, sealedBytes(32, 'q')), http.StatusForbidden, "key-proof")
}

func TestStoringTheFirstAccountKeyMakesTheCallerKeyed(t *testing.T) {
	t.Parallel()
	s := newServer(t)
	m := newSignedIn(t, s)
	op := opIn{uuid.NewString(), []byte("x")}
	wantProblemOf(t, "push before any key", pushOps(t, s, m, op), http.StatusForbidden, "key-generation")
	must(t, "store", putAccountKey(t, s, m, firstAccountKey(sealedBytes(32, 'p'), 'a')), http.StatusNoContent)
	m.generation = 1
	wantStatus(t, "push after storing the key", pushOps(t, s, m, op), http.StatusOK)
}

func TestKeyProofMarksTheDeviceKeyedOnlyForTheCurrentGenerationsProof(t *testing.T) {
	t.Parallel()
	s := newServer(t)
	owner := newMember(t, s)
	d := owner.anotherSignedIn(t, s, "second")
	op := opIn{uuid.NewString(), []byte("x")}

	wrong := append([]byte{}, owner.proof...)
	wrong[0] ^= 1
	wantProblemOf(t, "a wrong proof", proveKey(t, s, d, 1, wrong), http.StatusForbidden, "key-proof")
	wantProblemOf(t, "the right proof at generation 2", proveKey(t, s, d, 2, owner.proof), http.StatusForbidden, "key-proof")
	wantProblemOf(t, "push after refused proofs", pushOps(t, s, d, op), http.StatusForbidden, "key-generation")

	wantStatus(t, "the right proof", proveKey(t, s, d, 1, owner.proof), http.StatusNoContent)
	d.generation = 1
	wantStatus(t, "push after the proof", pushOps(t, s, d, op), http.StatusOK)
}

func TestKeyProofOfAUserWithoutAKeyIsRefused(t *testing.T) {
	t.Parallel()
	s := newServer(t)
	m := newSignedIn(t, s)
	wantProblemOf(t, "prove", proveKey(t, s, m, 1, sealedBytes(32, 'p')), http.StatusForbidden, "key-proof")
}

func TestAccountKeyOfOneUserIsHiddenFromAnother(t *testing.T) {
	t.Parallel()
	s := newServer(t)
	owner, other := newMember(t, s), newSignedIn(t, s)
	wantProblem(t, "another user reads", call(t, s, "GET", "/v2/account-key", other.access, nil), http.StatusNotFound)
	wantProblemOf(t, "another user proves with the owner's proof", proveKey(t, s, other, 1, owner.proof), http.StatusForbidden, "key-proof")
	wantStatus(t, "another user stores their own", putAccountKey(t, s, other, firstAccountKey(sealedBytes(32, 'o'), 'o')), http.StatusNoContent)
	wantWraps(t, "the owner reads", readAccountKey(t, s, owner).Wraps, wrapPair('a'))
	wantWraps(t, "the other user reads", readAccountKey(t, s, other).Wraps, wrapPair('o'))
}

func TestMalformedAccountKeysAreInvalid(t *testing.T) {
	t.Parallel()
	s := newServer(t)
	m := newSignedIn(t, s)
	proof := sealedBytes(32, 'p')
	edit := func(change func(*api.PutAccountKeyRequest)) api.PutAccountKeyRequest {
		body := firstAccountKey(proof, 'a')
		change(&body)
		return body
	}
	for name, body := range map[string]any{
		"generation 2":                    edit(func(b *api.PutAccountKeyRequest) { b.Generation = 2 }),
		"one wrap":                        edit(func(b *api.PutAccountKeyRequest) { b.Wraps = b.Wraps[:1] }),
		"two passphrase wraps":            edit(func(b *api.PutAccountKeyRequest) { b.Wraps[1] = b.Wraps[0] }),
		"a recovery wrap with a kdf":      edit(func(b *api.PutAccountKeyRequest) { b.Wraps[1].Kdf = b.Wraps[0].Kdf }),
		"a passphrase wrap without a kdf": edit(func(b *api.PutAccountKeyRequest) { b.Wraps[0].Kdf = nil }),
		"a wrap of 1025 bytes":            edit(func(b *api.PutAccountKeyRequest) { b.Wraps[1].Data = sealedBytes(1025, 'k') }),
		"a proof of 31 bytes":             edit(func(b *api.PutAccountKeyRequest) { b.Proof = sealedBytes(31, 'p') }),
		"a salt of 15 bytes":              edit(func(b *api.PutAccountKeyRequest) { b.Wraps[0].Kdf.Salt = sealedBytes(15, 's') }),
		"no proof":                        map[string]any{"generation": 1, "wraps": wrapPair('a')},
		"proof not base64":                map[string]any{"generation": 1, "wraps": wrapPair('a'), "proof": "not base64!"},
	} {
		wantProblem(t, name, putAccountKey(t, s, m, body), http.StatusBadRequest)
	}
	wantProblem(t, "read after refused stores", call(t, s, "GET", "/v2/account-key", m.access, nil), http.StatusNotFound)
}

func TestWrapIsReplacedAtTheCurrentGenerationOnly(t *testing.T) {
	t.Parallel()
	s := newServer(t)
	m := newMember(t, s)
	changed := wrapPair('c')[0]
	wantStatus(t, "a new passphrase", putWrap(t, s, m, "passphrase", api.PutWrapRequest{Generation: 1, Kdf: changed.Kdf, Data: changed.Data}), http.StatusNoContent)
	wantWraps(t, "after a new passphrase", readAccountKey(t, s, m).Wraps, api.WrapPair{changed, wrapPair('a')[1]})

	recovery := sealedBytes(65, 'r')
	wantStatus(t, "a new recovery key", putWrap(t, s, m, "recovery", api.PutWrapRequest{Generation: 1, Data: recovery}), http.StatusNoContent)
	want := api.WrapPair{changed, {Kind: api.Recovery, Data: recovery}}
	wantWraps(t, "after a new recovery key", readAccountKey(t, s, m).Wraps, want)

	wantProblem(t, "generation 2", putWrap(t, s, m, "recovery", api.PutWrapRequest{Generation: 2, Data: sealedBytes(65, 'x')}), http.StatusConflict)
	wantProblem(t, "a recovery wrap with a kdf", putWrap(t, s, m, "recovery", api.PutWrapRequest{Generation: 1, Kdf: changed.Kdf, Data: sealedBytes(65, 'x')}), http.StatusBadRequest)
	wantProblem(t, "a passphrase wrap without a kdf", putWrap(t, s, m, "passphrase", api.PutWrapRequest{Generation: 1, Data: sealedBytes(65, 'x')}), http.StatusBadRequest)
	wantProblem(t, "an unknown kind", putWrap(t, s, m, "pin", api.PutWrapRequest{Generation: 1, Data: sealedBytes(65, 'x')}), http.StatusBadRequest)
	wantProblemOf(t, "a device that is not keyed", putWrap(t, s, m.anotherSignedIn(t, s, "second"), "recovery", api.PutWrapRequest{Generation: 1, Data: sealedBytes(65, 'x')}), http.StatusForbidden, "key-generation")
	wantWraps(t, "after refused replacements", readAccountKey(t, s, m).Wraps, want)
}

func TestResetLeavesOnlyTheNewSnapshotAndCutsOffTheOtherDevices(t *testing.T) {
	t.Parallel()
	s := newServer(t)
	a := newMember(t, s)
	b := a.another(t, s, "second")
	pushMany(t, s, b, 3)
	ops := listOps(t, s, a, "").Ops
	if len(ops) != 3 {
		t.Fatalf("listed %d ops, want 3", len(ops))
	}
	must(t, "snapshot through the last op", putSnapshot(t, s, a, ops[2].Seq, "old"), http.StatusNoContent)

	newProof := sealedBytes(32, 'n')
	next := ops[2].Seq + 1
	wantProblem(t, "generation 1", resetAccountKey(t, s, a, resetBody(1, next, newProof, 'n', "new")), http.StatusConflict)
	wantProblem(t, "generation 3", resetAccountKey(t, s, a, resetBody(3, next, newProof, 'n', "new")), http.StatusConflict)
	wantStatus(t, "reset to generation 2", resetAccountKey(t, s, a, resetBody(2, next, newProof, 'n', "new")), http.StatusNoContent)

	snap := readJSON[api.Snapshot](t, must(t, "read the snapshot", call(t, s, "GET", "/v2/snapshot", a.access, nil), http.StatusOK))
	if snap.Seq != ops[2].Seq+1 || string(snap.Data) != "new" {
		t.Errorf("read the snapshot at seq %d %q, want the reset's at the seq after the last op, %d %q", snap.Seq, snap.Data, ops[2].Seq+1, "new")
	}
	wantProblem(t, "list ops from the start", call(t, s, "GET", "/v2/ops", a.access, nil), http.StatusConflict)
	if rest := listOps(t, s, a, fmt.Sprintf("?after=%d", snap.Seq)).Ops; len(rest) != 0 {
		t.Errorf("after the reset listed %+v, want no op", rest)
	}
	key := readAccountKey(t, s, b)
	if key.Generation != 2 {
		t.Errorf("read generation %d, want 2", key.Generation)
	}
	wantWraps(t, "the other device reads the wraps", key.Wraps, wrapPair('n'))

	op := opIn{uuid.NewString(), []byte("after")}
	for name, r := range map[string]reply{
		"push":              pushOps(t, s, b, op),
		"list ops":          call(t, s, "GET", "/v2/ops?after="+fmt.Sprint(snap.Seq), b.access, nil),
		"read the snapshot": call(t, s, "GET", "/v2/snapshot", b.access, nil),
		"delete a device":   call(t, s, "DELETE", "/v2/devices/"+a.device, b.access, nil),
	} {
		wantProblemOf(t, "the other device's "+name, r, http.StatusForbidden, "key-generation")
	}
	wantProblemOf(t, "the old proof", proveKey(t, s, b, 1, a.proof), http.StatusForbidden, "key-proof")
	wantStatus(t, "the new proof", proveKey(t, s, b, 2, newProof), http.StatusNoContent)
	b.generation = 2
	must(t, "push after the new proof", pushOps(t, s, b, op), http.StatusOK)
	if rest := listOps(t, s, a, fmt.Sprintf("?after=%d", snap.Seq)).Ops; len(rest) != 1 || rest[0].Seq != snap.Seq+1 || string(rest[0].Data) != string(sealedAt(2, "after")) {
		t.Errorf("after the reset's seq listed %+v, want the one op pushed after at seq %d", rest, snap.Seq+1)
	}
}

func TestResetOfAUserWithoutOpsSendsEveryOtherDeviceToItsSnapshot(t *testing.T) {
	t.Parallel()
	s := newServer(t)
	a := newMember(t, s)
	b := a.another(t, s, "second")
	newProof := sealedBytes(32, 'n')
	must(t, "reset", resetAccountKey(t, s, a, resetBody(2, 1, newProof, 'n', "new")), http.StatusNoContent)

	snap := readJSON[api.Snapshot](t, must(t, "read the snapshot", call(t, s, "GET", "/v2/snapshot", a.access, nil), http.StatusOK))
	if snap.Seq != 1 || string(snap.Data) != "new" {
		t.Errorf("read the snapshot at seq %d %q, want the reset's at seq 1 %q", snap.Seq, snap.Data, "new")
	}
	must(t, "the new proof", proveKey(t, s, b, 2, newProof), http.StatusNoContent)
	wantProblem(t, "the other device lists ops from the start", call(t, s, "GET", "/v2/ops", b.access, nil), http.StatusConflict)
	if rest := listOps(t, s, b, fmt.Sprintf("?after=%d", snap.Seq)).Ops; len(rest) != 0 {
		t.Errorf("after the reset's seq listed %+v, want no op", rest)
	}
}

func TestResetForASeqThatIsNotTheLogsNextChangesNothing(t *testing.T) {
	t.Parallel()
	s := newServer(t)
	a := newMember(t, s)
	b := a.another(t, s, "second")
	pushMany(t, s, b, 3)
	ops := listOps(t, s, a, "").Ops
	if len(ops) != 3 {
		t.Fatalf("listed %d ops, want 3", len(ops))
	}
	must(t, "snapshot through the second op", putSnapshot(t, s, a, ops[1].Seq, "old"), http.StatusNoContent)

	newProof := sealedBytes(32, 'n')
	for name, seq := range map[string]int64{"the last op's": ops[2].Seq, "one past the next": ops[2].Seq + 2} {
		wantProblem(t, "reset at "+name+" seq", resetAccountKey(t, s, a, resetBody(2, seq, newProof, 'n', "new")), http.StatusConflict)
	}

	if got := readAccountKey(t, s, b); got.Generation != 1 {
		t.Errorf("after refused resets read generation %d, want 1", got.Generation)
	}
	snap := readJSON[api.Snapshot](t, must(t, "read the snapshot", call(t, s, "GET", "/v2/snapshot", b.access, nil), http.StatusOK))
	if snap.Seq != ops[1].Seq || string(snap.Data) != string(sealedAt(1, "old")) {
		t.Errorf("read the snapshot at seq %d %q, want the old one at %d %q", snap.Seq, snap.Data, ops[1].Seq, "old")
	}
	if got := listOps(t, s, b, fmt.Sprintf("?after=%d", snap.Seq)).Ops; len(got) != 1 || got[0].Seq != ops[2].Seq {
		t.Errorf("after the old snapshot listed %+v, want the op at seq %d", got, ops[2].Seq)
	}
	wantStatus(t, "reset at the next seq", resetAccountKey(t, s, a, resetBody(2, ops[2].Seq+1, newProof, 'n', "new")), http.StatusNoContent)
}

func TestResetByADeviceThatIsNotKeyedIsRefused(t *testing.T) {
	t.Parallel()
	s := newServer(t)
	a := newMember(t, s)
	pushMany(t, s, a, 1)
	b := a.anotherSignedIn(t, s, "second")
	wantProblemOf(t, "reset", resetAccountKey(t, s, b, resetBody(2, 2, sealedBytes(32, 'n'), 'n', "new")), http.StatusForbidden, "key-generation")
	if got := readAccountKey(t, s, a); got.Generation != 1 {
		t.Errorf("after a refused reset read generation %d, want 1", got.Generation)
	}
	if got := listOps(t, s, a, "").Ops; len(got) != 1 {
		t.Errorf("after a refused reset listed %d ops, want 1", len(got))
	}
}
