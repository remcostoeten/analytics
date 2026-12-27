import { alerts, discord, mail, resend, slack, smtp, webhook } from "@spoar/engine/alerts";
import { defineConfig } from "@spoar/engine/config";

const resendKey = process.env.RESEND_API_KEY;

export default defineConfig({
  plugins: [
    alerts({
      channels: [
        mail({
          transport: resendKey ? resend(resendKey) : smtp(process.env.MAIL_URL),
          from: process.env.MAIL_FROM || "Analytics <remco@gmail.com>",
        }),
        webhook(),
        discord({ retry: { maxAge: "1h" } }),
        slack({ retry: { maxAge: "1h" } }),
      ],
    }),
  ],
});
