import { TopBar } from "../../account";
import { Ground } from "../../ground";
import { GiftIntro } from "../../gift";

// A gift link: /gift/<code>. The page says what the gift is and starts the claim in the app; nothing here shows an
// amount before the box is opened.
export const metadata = { title: "A gift from Nest", description: "A USDC gift, invested your way on Base.", robots: { index: false, follow: false } };

export default async function GiftPage({ params }: { params: Promise<{ code: string }> }) {
  const code = (await params).code.toUpperCase();
  return (
    <>
      <Ground kind="contour" />
      <TopBar right={<a className="link" href="/">What is Nest?</a>} />
      <main className="page" id="content" tabIndex={-1}>
        <GiftIntro code={code} />
      </main>
    </>
  );
}
