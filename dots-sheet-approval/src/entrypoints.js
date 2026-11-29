/**
 * Dots Sheet Approval — client-callable surface (v0.1.1)
 *
 * These are the ONLY functions an adapter may expose to the outside world
 * (web endpoint or google.script.run). Rules:
 *   - Identity is derived here from the platform (identity provider), never
 *     from arguments or request bodies.
 *   - Every function independently enforces authorization through the engine.
 *   - Extra/unknown arguments are ignored; they can never carry authority.
 *   - Unknown exceptions become INTERNAL_ERROR with no detail (fail closed).
 */
(function (global) {
  'use strict';
  var E = (typeof require === 'function') ? require('./engine.js') : global.DotsApprovalEngine;

  var PUBLIC_ENTRYPOINTS = [
    'submitProposal', 'getProposalStatus',            // submitter channel
    'reviewList', 'reviewGet', 'reviewDecide', 'reviewRetryApply' // human reviewer channel
  ];

  function createEntrypoints(engine, identity) {
    function wrap(fn) {
      return function () {
        try {
          return { ok: true, data: fn.apply(null, arguments) };
        } catch (e) {
          if (e instanceof E.ApprovalError) return { ok: false, error: { code: e.code, message: e.message, details: e.details || undefined } };
          try { if (identity && identity.onInternalError) identity.onInternalError(e); } catch (ignore) { /* never let logging change the outcome */ }
          return { ok: false, error: { code: E.ERR.INTERNAL_ERROR, message: 'internal error; the outcome is unknown. Check the proposal status before retrying.' } };
        }
      };
    }
    function reviewerCtx() {
      var email = '';
      try { email = identity.activeUserEmail() || ''; } catch (e) { email = ''; }
      return { source: email ? 'active_user_session' : 'none', verifiedEmail: email };
    }
    function submitterAuth(req) {
      if (req && typeof req.credential === 'string') return { method: 'bearer', credential: req.credential };
      var email = '';
      try { email = identity.activeUserEmail() || ''; } catch (e) { email = ''; }
      return { method: 'verified_operator', verifiedEmail: email };
    }

    var api = {
      submitProposal: wrap(function (request) {
        return engine.submit(submitterAuth(request), request && request.proposal);
      }),
      getProposalStatus: wrap(function (request) {
        return engine.getStatus(submitterAuth(request), request && request.proposalId);
      }),
      reviewList: wrap(function () { return engine.listForReview(reviewerCtx()); }),
      reviewGet: wrap(function (proposalId) { return engine.getReviewView(reviewerCtx(), proposalId); }),
      reviewDecide: wrap(function (proposalId, decision, payloadSeal) {
        return engine.decide(reviewerCtx(), proposalId, decision, payloadSeal);
      }),
      reviewRetryApply: wrap(function (proposalId) { return engine.retryApply(reviewerCtx(), proposalId); })
    };
    return api;
  }

  var out = { PUBLIC_ENTRYPOINTS: PUBLIC_ENTRYPOINTS, createEntrypoints: createEntrypoints };
  if (typeof module !== 'undefined' && module.exports) module.exports = out; else global.DotsApprovalEntrypoints = out;
})(this);
