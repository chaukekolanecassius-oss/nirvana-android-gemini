package io.livekit.voiceassistantreactnative;

import static org.junit.Assert.*;
import java.net.URI;
import java.net.URLEncoder;
import org.junit.Test;

public class NativeOAuthUrlsTest {
    private static final String STATE = "0123456789abcdef0123456789abcdef";
    private static final String NONCE = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

    private URI url(String suffix) {
        return NativeOAuthUrls.parse(NativeOAuthUrls.ORIGIN + suffix);
    }

    private String authStart(String state) throws Exception {
        return "/~oauth/initiate?provider=google&redirect_uri=" +
            URLEncoder.encode(NativeOAuthUrls.ORIGIN + "/auth", "UTF-8") + "&state=" + state;
    }

    @Test public void exactHttpsOriginOnly() {
        assertTrue(NativeOAuthUrls.pathIs(url("/auth"), "/auth"));
        for (String bad : new String[] {
            "http://" + NativeOAuthUrls.HOST + "/auth",
            "https://" + NativeOAuthUrls.HOST + ".example/auth",
            "https://user@" + NativeOAuthUrls.HOST + "/auth",
            "https://" + NativeOAuthUrls.HOST + ":8443/auth",
            "https://" + NativeOAuthUrls.HOST + "/auth/",
            "https://" + NativeOAuthUrls.HOST + "/%61uth",
            "javascript:alert(1)", "intent://auth", "not a url"
        }) assertFalse(NativeOAuthUrls.pathIs(NativeOAuthUrls.parse(bad), "/auth"));
    }

    @Test public void authStartUsesExistingProviderRedirectAndRandomState() throws Exception {
        assertEquals(STATE, NativeOAuthUrls.authStartState(url(authStart(STATE))));
        assertNull(NativeOAuthUrls.authStartState(url(authStart("short"))));
        assertNull(NativeOAuthUrls.authStartState(url(authStart(STATE) + "&state=" + STATE)));
        assertNull(NativeOAuthUrls.authStartState(url(authStart(STATE).replace("provider=google", "provider=unknown"))));
        assertNull(NativeOAuthUrls.authStartState(url(authStart(STATE).replace("%2Fauth", "%2Fconnections"))));
    }

    @Test public void authStateCanReturnInQueryOrFragment() {
        assertEquals(STATE, NativeOAuthUrls.authReturnState(url("/auth?state=" + STATE + "&code=fixture")));
        assertEquals(STATE, NativeOAuthUrls.authReturnState(url("/auth#access_token=fixture&state=" + STATE)));
        assertNull(NativeOAuthUrls.authReturnState(url("/auth#access_token=fixture")));
    }

    @Test public void duplicateAndMalformedStateFailClosed() {
        assertNull(NativeOAuthUrls.authReturnState(url("/auth?state=" + STATE + "#state=" + STATE)));
        assertNull(NativeOAuthUrls.authReturnState(url("/auth?state=" + STATE + "&%73tate=other")));
        assertNull(NativeOAuthUrls.parse(NativeOAuthUrls.ORIGIN + "/auth?state=%ZZ"));
    }

    @Test public void gmailNonceRequiresExactPathAndOneQueryValue() {
        String query = "?connector_id=google_mail&_nirvana_native_nonce=" + NONCE + "&code=fixture";
        assertEquals(NONCE, NativeOAuthUrls.gmailReturnNonce(url(NativeOAuthUrls.GMAIL_PATH + query)));
        assertNull(NativeOAuthUrls.gmailReturnNonce(url("/auth" + query)));
        assertNull(NativeOAuthUrls.gmailReturnNonce(url(NativeOAuthUrls.GMAIL_PATH + query + "#fragment")));
        assertNull(NativeOAuthUrls.gmailReturnNonce(url(NativeOAuthUrls.GMAIL_PATH + query + "&_nirvana_native_nonce=" + NONCE)));
        assertNull(NativeOAuthUrls.gmailReturnNonce(url(NativeOAuthUrls.GMAIL_PATH + "?_nirvana_native_nonce=short")));
    }

    @Test public void bindingsMustMatchAndCannotBeMissingOrOversized() {
        assertTrue(NativeOAuthUrls.secretMatches(NONCE, NONCE));
        assertFalse(NativeOAuthUrls.secretMatches(NONCE, STATE));
        assertFalse(NativeOAuthUrls.secretMatches(null, null));
        assertFalse(NativeOAuthUrls.secretMatches(NONCE, null));
        assertFalse(NativeOAuthUrls.secretMatches(NONCE, "A".repeat(257)));
        assertNull(NativeOAuthUrls.parse("https://example.com/" + "A".repeat(32769)));
    }
}
