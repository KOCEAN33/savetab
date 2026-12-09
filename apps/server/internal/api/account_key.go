package api

import (
	"context"
	"encoding/json"

	"github.com/KOCEAN33/savetab/apps/server/internal/bus"
	"github.com/KOCEAN33/savetab/apps/server/internal/platform/errs"
)

// proofBytes is the length of a key proof, an HKDF-SHA-256 output.
const proofBytes = 32

func (h *Handlers) GetAccountKey(ctx context.Context, _ GetAccountKeyRequestObject) (GetAccountKeyResponseObject, error) {
	key, err := h.bus.AccountKey(ctx, callerOf(ctx).UserID)
	if err != nil {
		return nil, err
	}
	wraps := make([]Wrap, len(key.Wraps))
	for i, w := range key.Wraps {
		wraps[i] = Wrap{Kind: WrapKind(w.Kind), Data: w.Data}
		if w.KDF != nil {
			// The server stored this JSON from a KDF it decoded, so it decodes.
			wraps[i].Kdf = &KDF{}
			if err := json.Unmarshal(w.KDF, wraps[i].Kdf); err != nil {
				return nil, errs.Wrap(errs.Internal, "read account key", "", err)
			}
		}
	}
	return GetAccountKey200JSONResponse{Generation: key.Generation, Wraps: wraps}, nil
}

func (h *Handlers) PutAccountKey(ctx context.Context, req PutAccountKeyRequestObject) (PutAccountKeyResponseObject, error) {
	key, err := newAccountKey("put account key", req.Body.Generation, req.Body.Wraps, req.Body.Proof)
	if err != nil {
		return nil, err
	}
	if err := h.bus.PutAccountKey(ctx, callerOf(ctx), key); err != nil {
		return nil, err
	}
	return PutAccountKey204Response{}, nil
}

func (h *Handlers) ProveDeviceKey(ctx context.Context, req ProveDeviceKeyRequestObject) (ProveDeviceKeyResponseObject, error) {
	if err := checkProof("prove key", req.Body.Proof); err != nil {
		return nil, err
	}
	if err := h.bus.ProveKey(ctx, callerOf(ctx), req.Body.Generation, req.Body.Proof); err != nil {
		return nil, err
	}
	return ProveDeviceKey204Response{}, nil
}

func (h *Handlers) PutAccountKeyWrap(ctx context.Context, req PutAccountKeyWrapRequestObject) (PutAccountKeyWrapResponseObject, error) {
	wrap, err := wrapOf("put wrap", req.Kind, req.Body.Kdf, req.Body.Data)
	if err != nil {
		return nil, err
	}
	if err := h.bus.PutWrap(ctx, callerOf(ctx), req.Body.Generation, wrap); err != nil {
		return nil, err
	}
	return PutAccountKeyWrap204Response{}, nil
}

func (h *Handlers) ResetAccountKey(ctx context.Context, req ResetAccountKeyRequestObject) (ResetAccountKeyResponseObject, error) {
	key, err := newAccountKey("reset account key", req.Body.Generation, req.Body.Wraps, req.Body.Proof)
	if err != nil {
		return nil, err
	}
	key.Snapshot, key.SnapshotSeq = req.Body.Snapshot.Data, req.Body.Snapshot.Seq
	if err := h.bus.ResetAccountKey(ctx, callerOf(ctx), key); err != nil {
		return nil, err
	}
	return ResetAccountKey204Response{}, nil
}

// newAccountKey reads a generation's wraps and proof. The wraps are one of each kind.
func newAccountKey(op string, generation int32, pair WrapPair, proof []byte) (bus.NewAccountKey, error) {
	if err := checkProof(op, proof); err != nil {
		return bus.NewAccountKey{}, err
	}
	if len(pair) != 2 || pair[0].Kind == pair[1].Kind {
		return bus.NewAccountKey{}, errs.New(errs.Invalid, op, "wraps hold one passphrase wrap and one recovery wrap")
	}
	key := bus.NewAccountKey{Generation: generation, Proof: proof}
	for _, w := range pair {
		wrap, err := wrapOf(op, w.Kind, w.Kdf, w.Data)
		if err != nil {
			return bus.NewAccountKey{}, err
		}
		key.Wraps = append(key.Wraps, wrap)
	}
	return key, nil
}

// wrapOf reads one wrap. The passphrase wrap carries its kdf and the recovery wrap none.
func wrapOf(op string, kind WrapKind, kdf *KDF, data []byte) (bus.Wrap, error) {
	// The contract bounds the base64 text, which can hold two bytes more.
	if len(data) > maxMessageBytes {
		return bus.Wrap{}, errs.New(errs.Invalid, op, "data is over 1024 bytes")
	}
	if (kdf != nil) != (kind == Passphrase) {
		return bus.Wrap{}, errs.New(errs.Invalid, op, "the passphrase wrap carries a kdf and the recovery wrap none")
	}
	wrap := bus.Wrap{Kind: bus.WrapKind(kind), Data: data}
	if kdf != nil {
		// A struct of strings, integers, and bytes always marshals.
		wrap.KDF, _ = json.Marshal(kdf)
	}
	return wrap, nil
}

// checkProof holds a proof to its length, which the contract bounds only as base64 text.
func checkProof(op string, proof []byte) error {
	if len(proof) != proofBytes {
		return errs.New(errs.Invalid, op, "proof is not 32 bytes")
	}
	return nil
}
