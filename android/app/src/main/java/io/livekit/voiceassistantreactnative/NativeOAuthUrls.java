package io.livekit.voiceassistantreactnative;

import java.net.URI;
import java.net.URISyntaxException;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.List;

/** Exact callback matching; no URL or credential values are ever logged. */
final class NativeOAuthUrls {
    static final String HOST = BuildConfig.NIRVANA_HOST;
    static final String ORIGIN = "https://" + HOST;
    static final String AUTH_PATH = "/auth";
    static final String GMAIL_PATH = "/api/oauth/google/return";
    static final String NONCE_PARAM = "_nirvana_native_nonce";

    private NativeOAuthUrls() {}

    static URI parse(String value) {
        if (value == null || value.length() > 32768) return null;
        try {
            URI uri = new URI(value);
            return uri.isAbsolute() && !uri.isOpaque() ? uri : null;
        } catch (URISyntaxException ignored) {
            return null;
        }
    }

    static boolean isHttps(URI uri) {
        return uri != null && "https".equalsIgnoreCase(uri.getScheme()) &&
            uri.getHost() != null && uri.getRawUserInfo() == null &&
            (uri.getPort() == -1 || uri.getPort() == 443);
    }

    static boolean isAppOrigin(URI uri) {
        return isHttps(uri) && HOST.equalsIgnoreCase(uri.getHost());
    }

    static boolean pathIs(URI uri, String path) {
        return isAppOrigin(uri) && path.equals(uri.getRawPath());
    }

    static boolean isAuthStart(URI uri) {
        return pathIs(uri, "/~oauth/initiate");
    }

    static String authStartState(URI uri) {
        if (!isAuthStart(uri) || uri.getRawFragment() != null) return null;
        String provider = singleParameter(uri.getRawQuery(), "provider");
        String redirect = singleParameter(uri.getRawQuery(), "redirect_uri");
        String state = singleParameter(uri.getRawQuery(), "state");
        if (!("google".equals(provider) || "lovable".equals(provider)) ||
            !(ORIGIN + AUTH_PATH).equals(redirect) || state == null ||
            !state.matches("[a-fA-F0-9]{32}")) return null;
        return state;
    }

    static String authReturnState(URI uri) {
        if (!pathIs(uri, AUTH_PATH)) return null;
        List<String> values = parameters(uri.getRawQuery(), "state");
        values.addAll(parameters(uri.getRawFragment(), "state"));
        return values.size() == 1 ? values.get(0) : null;
    }

    static String gmailReturnNonce(URI uri) {
        if (!pathIs(uri, GMAIL_PATH) || uri.getRawFragment() != null) return null;
        String nonce = singleParameter(uri.getRawQuery(), NONCE_PARAM);
        return nonce != null && nonce.matches("[A-Za-z0-9_-]{43}") ? nonce : null;
    }

    static boolean secretMatches(String expected, String actual) {
        return expected != null && actual != null && actual.length() <= 256 &&
            MessageDigest.isEqual(expected.getBytes(StandardCharsets.UTF_8), actual.getBytes(StandardCharsets.UTF_8));
    }

    private static String singleParameter(String encoded, String name) {
        List<String> values = parameters(encoded, name);
        return values.size() == 1 ? values.get(0) : null;
    }

    private static List<String> parameters(String encoded, String name) {
        List<String> values = new ArrayList<>();
        if (encoded == null) return values;
        try {
            for (String pair : encoded.split("&", -1)) {
                int split = pair.indexOf('=');
                String key = URLDecoder.decode(split < 0 ? pair : pair.substring(0, split), "UTF-8");
                if (name.equals(key)) {
                    values.add(URLDecoder.decode(split < 0 ? "" : pair.substring(split + 1), "UTF-8"));
                }
            }
        } catch (Exception ignored) {
            values.clear();
        }
        return values;
    }
}
