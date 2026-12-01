package de.madsquirrel.hoerspielkiste;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Insets;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.inputmethod.EditorInfo;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/**
 * Hörspielkiste als eigene App: zeigt die Web-Oberfläche der Home-Assistant-App ohne Adressleiste;
 * Status- und Navigationsleiste von Android bleiben sichtbar. Die Adresse im Heimnetz (z. B. http://<PI-IP>:8099) wird beim ersten Start
 * abgefragt und nur auf dem Gerät gespeichert. Seiten anderer Adressen öffnen im Browser.
 */
public class StartActivity extends Activity {

    private static final String EINSTELLUNGEN = "hoerspielkiste";
    private static final String SCHLUESSEL_ADRESSE = "adresse";
    private static final int STANDARD_PORT = 8099;
    private static final int ANFRAGE_DATEI = 1;
    /** Nach einem Verbindungsfehler (z. B. Neustart der HA-App beim Update) automatisch erneut versuchen. */
    private static final long WIEDERHOLEN_NACH_MS = 5000;

    private WebView webView;
    private ValueCallback<Uri[]> dateiRueckgabe;
    private final Handler handler = new Handler(Looper.getMainLooper());
    /** Gesetzt, solange die Fehlerseite sichtbar ist: der nächste automatische Versuch. */
    private Runnable wiederholung;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        String adresse = einstellungen().getString(SCHLUESSEL_ADRESSE, null);
        if (adresse == null) {
            zeigeEinrichtung(null);
        } else {
            zeigeHoerspielkiste(adresse, savedInstanceState);
        }
    }

    private SharedPreferences einstellungen() {
        return getSharedPreferences(EINSTELLUNGEN, MODE_PRIVATE);
    }

    /**
     * Macht aus der Eingabe eine Adresse mit Schema und Port, z. B. „192.0.2.20“ → „http://192.0.2.20:8099/“.
     * Gibt null zurück, wenn die Eingabe keine gültige http(s)-Adresse ist.
     */
    static String normalisiere(String eingabe) {
        if (eingabe == null) return null;
        String text = eingabe.trim();
        if (text.isEmpty()) return null;
        if (!text.contains("://")) text = "http://" + text;
        Uri uri = Uri.parse(text);
        String schema = uri.getScheme();
        String host = uri.getHost();
        if (schema == null || host == null || host.isEmpty()) return null;
        schema = schema.toLowerCase();
        if (!schema.equals("http") && !schema.equals("https")) return null;
        int port = uri.getPort();
        if (port == -1 && schema.equals("http")) port = STANDARD_PORT;
        return schema + "://" + host + (port == -1 ? "" : ":" + port) + "/";
    }

    /** Gleicher Server wie die gespeicherte Adresse (Schema, Host und Port)? */
    private static boolean gleicherServer(Uri ziel, Uri basis) {
        return ziel.getScheme() != null
                && ziel.getScheme().equalsIgnoreCase(basis.getScheme())
                && ziel.getHost() != null
                && ziel.getHost().equalsIgnoreCase(basis.getHost())
                && effektiverPort(ziel) == effektiverPort(basis);
    }

    private static int effektiverPort(Uri uri) {
        if (uri.getPort() != -1) return uri.getPort();
        return "https".equalsIgnoreCase(uri.getScheme()) ? 443 : 80;
    }

    // ---------- Hörspielkiste ----------

    @SuppressLint("SetJavaScriptEnabled")
    private void zeigeHoerspielkiste(String adresse, Bundle zustand) {
        stoppeWiederholung();
        final Uri basis = Uri.parse(adresse);
        webView = new WebView(this);
        webView.setBackgroundColor(getColor(R.color.hintergrund));
        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri ziel = request.getUrl();
                if (gleicherServer(ziel, basis)) return false;
                oeffneExtern(ziel);
                return true;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) {
                    // Nicht im Callback der WebView selbst zerstören, sondern danach.
                    String grund = String.valueOf(error.getDescription());
                    view.post(() -> {
                        if (webView == view) zeigeFehler(adresse, grund);
                    });
                }
            }
        });

        // Datei-Auswahl für das Hochladen der Kinderfotos im Elternbereich.
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> rueckgabe, FileChooserParams parameter) {
                if (dateiRueckgabe != null) dateiRueckgabe.onReceiveValue(null);
                dateiRueckgabe = rueckgabe;
                try {
                    startActivityForResult(parameter.createIntent(), ANFRAGE_DATEI);
                    return true;
                } catch (Exception e) {
                    dateiRueckgabe = null;
                    return false;
                }
            }
        });

        zeige(webView);
        if (zustand == null || webView.restoreState(zustand) == null) {
            webView.loadUrl(adresse);
        }
    }

    private void oeffneExtern(Uri ziel) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, ziel));
        } catch (Exception ignoriert) {
            // Kein Browser installiert: Link wird nicht geöffnet.
        }
    }

    @Override
    protected void onActivityResult(int anfrage, int ergebnis, Intent daten) {
        super.onActivityResult(anfrage, ergebnis, daten);
        if (anfrage == ANFRAGE_DATEI && dateiRueckgabe != null) {
            dateiRueckgabe.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(ergebnis, daten));
            dateiRueckgabe = null;
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle zustand) {
        super.onSaveInstanceState(zustand);
        if (webView != null) webView.saveState(zustand);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) webView.onResume();
        // Zurück aus dem Hintergrund und die Fehlerseite ist offen: sofort neu versuchen.
        if (wiederholung != null) {
            handler.removeCallbacks(wiederholung);
            handler.post(wiederholung);
        }
    }

    @Override
    protected void onPause() {
        if (webView != null) webView.onPause();
        if (wiederholung != null) handler.removeCallbacks(wiederholung);
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        stoppeWiederholung();
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    /**
     * Status- und Navigationsleiste bleiben sichtbar (Android-Knöpfe bedienbar). Ab Android 11 zeichnet die App
     * selbst bis an den Rand; zeige() rückt den Inhalt um die Leisten (und die Tastatur) ein. Dunkle Symbole
     * auf der hellen Fläche.
     */
    private void systemleisten() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return;
        try {
            // Erst nach setContentView aufrufen: Vorher gibt es das Fenster-Dekor noch nicht, und
            // getInsetsController() stürzt auf manchen Android-Versionen ab.
            getWindow().getDecorView();
            getWindow().setDecorFitsSystemWindows(false);
            WindowInsetsController c = getWindow().getInsetsController();
            if (c != null) {
                c.show(WindowInsets.Type.systemBars());
                int hell = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                        | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                c.setSystemBarsAppearance(hell, hell);
            }
        } catch (RuntimeException e) {
            // Nur Darstellung der Leisten betroffen; die App läuft weiter.
        }
    }

    /** Zeigt den Inhalt unterhalb der Statusleiste und oberhalb der Navigationsleiste bzw. Tastatur. */
    private void zeige(View inhalt) {
        FrameLayout rahmen = new FrameLayout(this);
        rahmen.setBackgroundColor(getColor(R.color.hintergrund));
        rahmen.addView(inhalt, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            rahmen.setOnApplyWindowInsetsListener((v, insets) -> {
                Insets r = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.ime()
                        | WindowInsets.Type.displayCutout());
                v.setPadding(r.left, r.top, r.right, r.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        setContentView(rahmen);
        systemleisten();
        rahmen.requestApplyInsets();
    }

    // ---------- Einrichtung und Fehler ----------

    private void zeigeEinrichtung(String vorbelegung) {
        stoppeWiederholung();
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        LinearLayout spalte = spalte();
        spalte.addView(titel("Hörspielkiste einrichten"));
        spalte.addView(text("Gib die Adresse der Hörspielkiste im Heimnetz ein. Das ist die Adresse des Raspberry Pi, "
                + "zum Beispiel http://192.0.2.20:8099. Ohne Port wird 8099 verwendet. "
                + "Die Adresse wird nur auf diesem Gerät gespeichert."));

        final EditText feld = new EditText(this);
        feld.setSingleLine(true);
        feld.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        feld.setImeOptions(EditorInfo.IME_ACTION_GO);
        feld.setHint("http://…:8099");
        feld.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20);
        feld.setText(vorbelegung != null ? vorbelegung : "http://");
        feld.setSelection(feld.getText().length());
        feld.setContentDescription("Adresse der Hörspielkiste");
        spalte.addView(feld, abstand(24));

        final TextView fehler = text("");
        fehler.setTextColor(0xFFB42318);
        fehler.setVisibility(View.GONE);
        spalte.addView(fehler, abstand(8));

        Runnable speichern = () -> {
            String adresse = normalisiere(feld.getText().toString());
            if (adresse == null) {
                fehler.setText("Das ist keine gültige Adresse. Beispiel: http://192.0.2.20:8099");
                fehler.setVisibility(View.VISIBLE);
                return;
            }
            einstellungen().edit().putString(SCHLUESSEL_ADRESSE, adresse).apply();
            zeigeHoerspielkiste(adresse, null);
        };
        feld.setOnEditorActionListener((v, aktion, ereignis) -> {
            if (aktion == EditorInfo.IME_ACTION_GO) {
                speichern.run();
                return true;
            }
            return false;
        });
        Button knopf = knopf("Verbinden", true);
        knopf.setOnClickListener(v -> speichern.run());
        spalte.addView(knopf, abstand(16));
        zeige(rolle(spalte));
    }

    private void zeigeFehler(String adresse, String grund) {
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        LinearLayout spalte = spalte();
        spalte.addView(titel("Hörspielkiste nicht erreichbar"));
        spalte.addView(text("Ist das Gerät im WLAN zu Hause und läuft der Raspberry Pi?\n\nAdresse: " + adresse
                + "\nGrund: " + grund + "\n\nNeuer Versuch alle paar Sekunden …"));
        Button nochmal = knopf("Erneut versuchen", true);
        nochmal.setOnClickListener(v -> zeigeHoerspielkiste(adresse, null));
        spalte.addView(nochmal, abstand(24));
        Button aendern = knopf("Adresse ändern", false);
        aendern.setOnClickListener(v -> zeigeEinrichtung(adresse));
        spalte.addView(aendern, abstand(12));
        zeige(rolle(spalte));
        wiederholung = () -> zeigeHoerspielkiste(adresse, null);
        handler.postDelayed(wiederholung, WIEDERHOLEN_NACH_MS);
    }

    private void stoppeWiederholung() {
        if (wiederholung != null) {
            handler.removeCallbacks(wiederholung);
            wiederholung = null;
        }
    }

    private int dp(int wert) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, wert, getResources().getDisplayMetrics()));
    }

    private LinearLayout spalte() {
        LinearLayout spalte = new LinearLayout(this);
        spalte.setOrientation(LinearLayout.VERTICAL);
        spalte.setPadding(dp(24), dp(32), dp(24), dp(32));
        return spalte;
    }

    private ScrollView rolle(View inhalt) {
        ScrollView rolle = new ScrollView(this);
        rolle.setFillViewport(true);
        rolle.setBackgroundColor(getColor(R.color.hintergrund));
        LinearLayout mitte = new LinearLayout(this);
        mitte.setGravity(Gravity.CENTER_HORIZONTAL);
        mitte.addView(inhalt, new LinearLayout.LayoutParams(Math.min(dp(560), getResources().getDisplayMetrics().widthPixels),
                LinearLayout.LayoutParams.WRAP_CONTENT));
        rolle.addView(mitte);
        return rolle;
    }

    private TextView titel(String inhalt) {
        TextView t = new TextView(this);
        t.setText(inhalt);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, 32);
        t.setTypeface(Typeface.DEFAULT_BOLD);
        t.setTextColor(getColor(R.color.text));
        return t;
    }

    private TextView text(String inhalt) {
        TextView t = new TextView(this);
        t.setText(inhalt);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        t.setTextColor(getColor(R.color.text2));
        t.setPadding(0, dp(12), 0, 0);
        return t;
    }

    private Button knopf(String beschriftung, boolean primaer) {
        Button b = new Button(this);
        b.setText(beschriftung);
        b.setAllCaps(false);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        b.setTypeface(Typeface.DEFAULT_BOLD);
        b.setMinHeight(dp(64));
        GradientDrawable form = new GradientDrawable();
        form.setCornerRadius(dp(18));
        form.setColor(primaer ? getColor(R.color.primaer) : 0xFFFFFFFF);
        b.setBackground(form);
        b.setTextColor(primaer ? 0xFFFFFFFF : getColor(R.color.text));
        return b;
    }

    private LinearLayout.LayoutParams abstand(int oben) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        p.topMargin = dp(oben);
        return p;
    }
}
