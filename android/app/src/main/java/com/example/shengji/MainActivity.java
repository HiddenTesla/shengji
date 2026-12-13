package com.example.shengji;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // 忽略系统「字体大小」对 WebView 的缩放：本应用布局是固定设计稿等比缩放的，
        // 文字被单独放大后会压住控件（CSS 侧只负责禁止文字自动放大）。
        getBridge().getWebView().getSettings().setTextZoom(100);
    }
}
