#![forbid(unsafe_code)]
use clinical_core::{Citation, Document, Line, Preview, Source};
use std::collections::HashMap;

const FIXTURE: &str = include_str!("../../../fixtures/lines.tsv");

fn parse_fixture(input: &str) -> Result<HashMap<Source, Document>, String> {
    let mut rows = input.lines().enumerate();
    let header = "date\tdoc\trevision\tline_id\tstart_ms\tend_ms\ttext";
    if rows.next() != Some((0, header)) {
        return Err("invalid fixture header".into());
    }
    let mut groups: HashMap<Source, Vec<Line>> = HashMap::new();
    for (index, row) in rows {
        let row_number = index + 1;
        let fields: [&str; 7] = row.split('\t').collect::<Vec<_>>().try_into()
            .map_err(|_| format!("row {row_number}: expected 7 fields"))?;
        let [date, doc, revision, id, start, end, text] = fields;
        let number = |value: &str, field: &str| {
            value.parse::<u64>().map_err(|_| format!("row {row_number}: invalid {field}"))
        };
        let source = Source::new(date, doc, number(revision, "revision")?)
            .map_err(|err| format!("row {row_number}: {err:?}"))?;
        groups.entry(source).or_default().push(Line {
            id: number(id, "line_id")?,
            start_ms: number(start, "start_ms")?,
            end_ms: number(end, "end_ms")?,
            text: text.into(),
        });
    }
    groups.into_iter()
        .map(|(source, lines)| {
            let doc = Document::new(source.clone(), lines)
                .map_err(|err| format!("invalid fixture document: {err:?}"))?;
            Ok((source, doc))
        })
        .collect()
}

fn demo_source(doc: &str) -> Result<Source, String> {
    Source::new("2030-01-02", doc, 1).map_err(|err| format!("invalid selection: {err:?}"))
}

pub fn demo_documents() -> Result<[Document; 3], String> {
    let mut documents = parse_fixture(FIXTURE)?;
    let mut take = |id| {
        documents.remove(&demo_source(id)?).ok_or_else(|| String::from("missing demo document"))
    };
    Ok([take("main")?, take("special-demo")?, take("follow-up")?])
}

/// Both adapters use the same deliberately mixed set of synthetic citations.
pub fn demo_citations(document: &Document) -> Result<Vec<Citation<'_>>, String> {
    let quotes: &[(u64, &str)] = match document.source().doc() {
        "main" => &[(1, "稍后复核"), (1, "记录完成")],
        "special-demo" => &[(1, "记录完成")],
        "follow-up" => &[
            (4, "132/82 mmHg"),
            (6, "这周有头晕"),
            (8, "剂量需要再核对"),
            (12, "下次带药盒、用药清单和血压记录"),
        ],
        _ => return Err("unknown demo document".into()),
    };
    Ok(quotes
        .iter()
        .map(|&(line_id, quote)| Citation { source: document.source(), line_id, quote })
        .collect())
}

pub fn demo_preview(document: &Document, selected: &Source) -> Result<Preview, String> {
    let citations = demo_citations(document)?;
    document.preview_for(selected, &citations).map_err(|err| format!("preview: {err:?}"))
}

#[test]
fn follow_up_has_traceable_quotes_and_a_negation_to_review() {
    let docs = demo_documents().unwrap();
    let doc = docs.iter().find(|doc| doc.source().doc() == "follow-up").unwrap();
    assert!(doc.lines().len() >= 10);
    let preview = demo_preview(doc, doc.source()).unwrap();
    assert_eq!((preview.confirmed, preview.review), (3, 1));
    for citation in demo_citations(doc).unwrap() {
        assert!(doc.lines().iter().any(|line| line.id == citation.line_id));
    }
}

#[test]
fn malformed_fixture_reports_row_or_field_without_echoing_text() {
    let header = "date\tdoc\trevision\tline_id\tstart_ms\tend_ms\ttext";
    for (row, reason) in [
        ("bad", "7 fields"),
        ("2030-02-30\tmain\t1\t1\t0\t1\tsample", "InvalidDate"),
        ("2030-01-02\tmain\t1\tbad\t0\t1\tsample", "line_id"),
        ("2030-01-02\tmain\t1\t1\t1\t1\tsample", "InvalidTime"),
    ] {
        let err = parse_fixture(&format!("{header}\n{row}")).unwrap_err();
        assert!(err.contains(reason), "{err}");
        assert!(!err.contains("sample"));
    }
}

#[test]
fn fixture_isolates_same_line_number() {
    let documents = parse_fixture(FIXTURE).unwrap();
    let a = &documents[&demo_source("main").unwrap()];
    let b = &documents[&demo_source("special-demo").unwrap()];
    assert_eq!(a.lines()[0].id, b.lines()[0].id);
    assert_ne!(a.lines()[0].text, b.lines()[0].text);
    let quote = clinical_core::Citation {
        source: a.source(),
        line_id: 1,
        quote: "记录完成",
    };
    assert_eq!(a.check(&quote), clinical_core::Check::Review);
    assert_eq!(b.check(&quote), clinical_core::Check::WrongDocument);
}
