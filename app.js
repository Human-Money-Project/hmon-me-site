(function (root) {
  'use strict';

  var ALLOWED_TYPES = new Set([
    'contact',
    'pay',
    'sync',
    'cell',
    'recovery-req',
    'recovery-reply',
  ]);
  var MAX_FRAGMENT_CHARS = 8192;
  var BASE64URL_NO_PAD_RE = /^[A-Za-z0-9_-]+$/;
  var DISALLOWED_CTRL_BIDI_RE = /[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/;

  function decodeBase64UrlUtf8(raw) {
    if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_FRAGMENT_CHARS) {
      return null;
    }
    if (!BASE64URL_NO_PAD_RE.test(raw) || raw.length % 4 === 1) {
      return null;
    }
    var b64 = raw.replace(/-/g, '+').replace(/_/g, '/');
    var pad = (4 - (b64.length % 4)) % 4;
    var padded = b64 + '='.repeat(pad);

    var bin;
    try {
      bin = atob(padded);
    } catch (_err) {
      return null;
    }

    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i += 1) {
      bytes[i] = bin.charCodeAt(i);
    }

    var decoded;
    try {
      var decoder = new TextDecoder('utf-8', { fatal: true });
      decoded = decoder.decode(bytes);
    } catch (_err) {
      return null;
    }

    if (!decoded || DISALLOWED_CTRL_BIDI_RE.test(decoded)) {
      return null;
    }
    return decoded;
  }

  function isValidUnpaddedBase64Url(raw) {
    if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_FRAGMENT_CHARS) {
      return false;
    }
    if (!BASE64URL_NO_PAD_RE.test(raw) || raw.length % 4 === 1) {
      return false;
    }
    var b64 = raw.replace(/-/g, '+').replace(/_/g, '/');
    var pad = (4 - (b64.length % 4)) % 4;
    try {
      var bin = atob(b64 + '='.repeat(pad));
      return bin.length > 0;
    } catch (_err) {
      return false;
    }
  }

  function extractKind(pathname) {
    if (typeof pathname !== 'string') {
      return null;
    }
    var trimmed = pathname.replace(/\/+$/, '');
    if (!trimmed.startsWith('/')) {
      return null;
    }
    var segment = trimmed.slice(1);
    if (!segment || segment.includes('/')) {
      return null;
    }
    var lower = segment.replace(/\.html$/i, '').toLowerCase();
    return ALLOWED_TYPES.has(lower) ? lower : null;
  }

  function resolveWebShareUrl(pathname, search, hash) {
    var kind = extractKind(pathname);
    if (!kind) {
      return { ok: false, error: 'unsupported_path' };
    }
    if (typeof search === 'string' && search.length > 0) {
      return { ok: false, error: 'query_not_allowed' };
    }
    if (typeof hash !== 'string' || !hash.startsWith('#') || hash.length <= 1) {
      return { ok: false, error: 'missing_fragment' };
    }

    var fragment = hash.slice(1);
    if (fragment.length > MAX_FRAGMENT_CHARS) {
      return { ok: false, error: 'fragment_too_large' };
    }
    if (!BASE64URL_NO_PAD_RE.test(fragment)) {
      return { ok: false, error: 'invalid_fragment' };
    }

    if (kind === 'recovery-reply') {
      // Direct unpadded base64url encrypted package (no double base64, no v=1&data= wrapper).
      // Reject accidentally double-wrapped query strings ("v=1&data=...") and tiny garbage.
      if (!isValidUnpaddedBase64Url(fragment) || fragment.length < 32) {
        return { ok: false, error: 'invalid_fragment' };
      }
      var maybeQuery = decodeBase64UrlUtf8(fragment);
      if (maybeQuery) {
        var lowerQuery = maybeQuery.toLowerCase();
        if (lowerQuery.startsWith('v=') && lowerQuery.includes('&data=')) {
          return { ok: false, error: 'invalid_fragment' };
        }
      }
      return {
        ok: true,
        kind: kind,
        canonicalUri: 'humoco://recovery-reply?v=1&data=' + fragment,
        fullShareUrl: 'https://hmon.me/' + kind + '#' + fragment,
      };
    }

    var decodedQuery = decodeBase64UrlUtf8(fragment);
    if (!decodedQuery || !decodedQuery.includes('=')) {
      return { ok: false, error: 'invalid_fragment' };
    }

    return {
      ok: true,
      kind: kind,
      canonicalUri: 'humoco://' + kind + '?' + decodedQuery,
      fullShareUrl: 'https://hmon.me/' + kind + '#' + fragment,
    };
  }

  function showNotice(el, message) {
    if (!el) return;
    el.textContent = message;
    el.classList.remove('hidden');
  }

  function initBrowser() {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return;
    }

    var originalPathname = window.location.pathname;
    var originalSearch = window.location.search;
    var originalHash = window.location.hash;

    var result = resolveWebShareUrl(originalPathname, originalSearch, originalHash);

    // Scrub fragment/query from address bar immediately so claim codes, open tokens,
    // and payment notes do not persist in browser history or browser cloud sync.
    if (originalHash || originalSearch) {
      try {
        window.history.replaceState(null, '', originalPathname);
      } catch (_err) {
        // Ignore restricted history contexts.
      }
    }

    var openBtn = document.getElementById('open-app-btn');
    var copyBtn = document.getElementById('copy-link-btn');
    var noticeEl = document.getElementById('link-notice');
    var hintEl = document.getElementById('desktop-hint');

    if (result.ok) {
      if (openBtn) {
        openBtn.setAttribute('href', result.canonicalUri);
        openBtn.setAttribute('aria-disabled', 'false');
      }
      if (copyBtn) {
        copyBtn.disabled = false;
        copyBtn.addEventListener('click', function () {
          if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            navigator.clipboard.writeText(result.fullShareUrl).then(
              function () {
                copyBtn.textContent = 'Link copied';
              },
              function () {
                showNotice(noticeEl, 'Could not copy automatically. Please copy the link from your chat message.');
              }
            );
          } else {
            showNotice(noticeEl, 'Could not copy automatically. Please copy the link from your chat message.');
          }
        });
      }
      if (hintEl) {
        hintEl.classList.remove('hidden');
      }
      return;
    }

    if (result.error === 'query_not_allowed') {
      showNotice(
        noticeEl,
        'Rejected: Link data must appear after "#", not in a "?" query string. Ask the sender for a fresh Human Money link.'
      );
    } else if (result.error === 'fragment_too_large' || result.error === 'invalid_fragment') {
      showNotice(
        noticeEl,
        'This link payload is invalid or too large. Ask the sender to share the link again or send a Human Money file.'
      );
    } else if (result.error === 'missing_fragment') {
      showNotice(
        noticeEl,
        'No link payload was included after "#". Open the complete link shared with you in your messenger.'
      );
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      ALLOWED_TYPES: Array.from(ALLOWED_TYPES),
      MAX_FRAGMENT_CHARS: MAX_FRAGMENT_CHARS,
      resolveWebShareUrl: resolveWebShareUrl,
    };
  } else {
    root.HumocoShareLink = {
      resolveWebShareUrl: resolveWebShareUrl,
    };
    if (typeof document !== 'undefined') {
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initBrowser);
      } else {
        initBrowser();
      }
    }
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
