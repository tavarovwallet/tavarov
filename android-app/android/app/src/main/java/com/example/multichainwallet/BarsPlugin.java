package com.example.multichainwallet;

import android.graphics.Color;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/* Страница сообщает, светлая она сейчас или тёмная: по этому красятся значки
   часов и батареи. Сама система знает только свою тему, а в кошельке её
   можно выбрать отдельно. */
@CapacitorPlugin(name = "NonBars")
public class BarsPlugin extends Plugin {
  @PluginMethod
  public void look(PluginCall call) {
    final boolean dark = Boolean.TRUE.equals(call.getBoolean("dark"));
    int parsed;
    try { parsed = Color.parseColor(call.getString("color", "")); }
    catch (Exception e) { parsed = dark ? 0xFF0A0A0C : 0xFFF4F4F6; }
    final int color = parsed;
    getActivity().runOnUiThread(() -> {
      if (getActivity() instanceof MainActivity) ((MainActivity) getActivity()).barsLook(dark, color);
      call.resolve();
    });
  }
}
