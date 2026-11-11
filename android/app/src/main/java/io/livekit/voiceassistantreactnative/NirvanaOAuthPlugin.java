package io.livekit.voiceassistantreactnative;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Only prepares a one-time return binding; it cannot read tokens or open arbitrary URLs. */
@CapacitorPlugin(name = "NirvanaOAuth")
public class NirvanaOAuthPlugin extends Plugin {
    @PluginMethod
    public void prepareGmail(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (!(getActivity() instanceof MainActivity)) {
                call.reject("Please reopen Nirvana and try connecting Gmail again.");
                return;
            }
            String nonce = ((MainActivity) getActivity()).prepareGmail();
            if (nonce == null) {
                call.reject("Nirvana is not ready. Please try again.");
                return;
            }
            JSObject result = new JSObject();
            result.put("nonce", nonce);
            call.resolve(result);
        });
    }
}
