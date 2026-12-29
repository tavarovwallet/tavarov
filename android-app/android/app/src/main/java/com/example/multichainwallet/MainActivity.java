package com.example.multichainwallet;

import android.content.pm.PackageInfo;
import android.content.res.Configuration;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

/* Системная кнопка «Назад».

   Без этого Android закрывал приложение с любого экрана: открыл монету или
   настройки, нажал «назад» — и вылетел на рабочий стол. Теперь кнопка сначала
   спрашивает страницу: та закрывает окно, подэкран или вкладку и отвечает
   true. Ответ false — значит, мы уже на главном, и приложение сворачивается
   (не закрывается: так оно открывается снова мгновенно, как было). */
public class MainActivity extends BridgeActivity {
  @Override
  public void onCreate(Bundle savedInstanceState) {
    registerPlugin(ShareFilePlugin.class);   // резервная копия в Google Диск
    registerPlugin(BarsPlugin.class);        // цвет значков часов и батареи
    super.onCreate(savedInstanceState);
    boolean night = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
    barsLook(night, night ? 0xFF0A0A0C : 0xFFF4F4F6);
    roomForBars();
    getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
      @Override
      public void handleOnBackPressed() {
        WebView web = (getBridge() != null) ? getBridge().getWebView() : null;
        if (web == null) { moveTaskToBack(true); return; }
        web.evaluateJavascript(
          "(function(){try{return !!(window.nonGoBack && window.nonGoBack());}catch(e){return false;}})()",
          value -> { if (!"true".equals(value)) moveTaskToBack(true); });
      }
    });
  }

  /* Полосы системы — под цвет страницы, значки на них — тёмные на светлом и
     светлые на тёмном. С Android 15 полосы прозрачные, и цвет им задаёт сама
     страница: здесь остаются только значки. */
  void barsLook(boolean dark, int color) {
    Window w = getWindow();
    WindowInsetsControllerCompat c = WindowCompat.getInsetsController(w, w.getDecorView());
    w.getDecorView().setBackgroundColor(color);
    if (Build.VERSION.SDK_INT >= 23) {
      c.setAppearanceLightStatusBars(!dark);
      if (Build.VERSION.SDK_INT < 35) w.setStatusBarColor(color);
    }
    if (Build.VERSION.SDK_INT >= 26) {
      c.setAppearanceLightNavigationBars(!dark);
      if (Build.VERSION.SDK_INT < 35) w.setNavigationBarColor(color);
    }
  }

  /* С Android 15 страница занимает весь экран, вместе с местом под часами,
     кнопками и клавиатурой. Отступы она берёт сама, но понимать их WebView
     научился с версии 139. Если он старше, отодвигаем страницу отсюда. */
  private void roomForBars() {
    if (Build.VERSION.SDK_INT < 35 || getBridge() == null || webViewVersion() >= 139) return;
    ViewCompat.setOnApplyWindowInsetsListener(getBridge().getWebView(), (View v, WindowInsetsCompat all) -> {
      Insets bars = all.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
      Insets keys = all.getInsets(WindowInsetsCompat.Type.ime());
      ViewGroup.MarginLayoutParams p = (ViewGroup.MarginLayoutParams) v.getLayoutParams();
      p.setMargins(bars.left, bars.top, bars.right, Math.max(bars.bottom, keys.bottom));
      v.setLayoutParams(p);
      return WindowInsetsCompat.CONSUMED;
    });
  }

  private int webViewVersion() {
    try {
      PackageInfo i = WebView.getCurrentWebViewPackage();
      return i == null ? 0 : Integer.parseInt(i.versionName.split("\\.")[0]);
    } catch (Exception e) { return 0; }
  }
}
