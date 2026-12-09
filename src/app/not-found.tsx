import { SiteFooter, TopBar } from "./account";
import { Ground } from "./ground";

export const metadata = { title: "Nest: page not found" };

export default function NotFound() {
  return (
    <>
      <Ground kind="contour" />
      <TopBar right={<a className="link" href="/">Open Nest</a>} />
      <main className="page pay" id="content" tabIndex={-1}>
        <section className="panel">
          <h1 className="t-title">Page not found</h1>
          <a className="link" href="/">Go to Nest</a>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
