export const metadata = {
  title: "2-Player Shooter",
  description: "A simple 2-player canvas shooting game built with Next.js",
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, background: "#0f172a", overscrollBehavior: "none" }}>
        {children}
      </body>
    </html>
  );
}