// "Find your BIB number" card on Race Info. Placeholder for now: the form is shown but disabled
// until the lookup (by name or mobile number) is connected to the registration data.
export default function BibSearch() {
  return (
    <article className="info-card bib-search reveal" id="find-bib">
      <h3>Find your BIB number</h3>
      <p className="hi">नाम या मोबाइल नंबर से अपना बिब नंबर खोजें</p>
      <form className="results-form" aria-describedby="bib-search-note">
        <label htmlFor="bib-search">Name or mobile number</label>
        <div className="results-row">
          <input id="bib-search" name="q" placeholder="e.g. Priya Sharma or 98XXXXXXXX" autoComplete="off" disabled />
          <button type="submit" className="btn btn-primary" disabled>
            Search
          </button>
        </div>
      </form>
      <p className="note" id="bib-search-note">
        BIB search opens here once BIB numbers are allotted.
        <br />
        <span className="hi">बिब नंबर जारी होने के बाद यहाँ खोज सकेंगे।</span>
      </p>
    </article>
  );
}
