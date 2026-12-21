use clinical_core::{Check, Citation, Document, Line, Source, ValidationError};

fn line(id: u64, text: &str) -> Line {
    Line {
        id,
        start_ms: 100,
        end_ms: 700,
        text: text.into(),
    }
}

fn source() -> Source {
    Source::new("2030-01-02", "main", 2).unwrap()
}

#[test]
fn validates_business_date_doc_and_revision() {
    for date in ["0000-01-01", "1900-02-29", "2025-02-29", "2024-04-31",
                 "2024-00-01", "2024-13-01", "2024-01-00", "2024-1-01", "2024-01-0x"] {
        assert_eq!(Source::new(date, "main", 1), Err(ValidationError::InvalidDate));
    }
    for doc in ["", "a/b", "中", "main.txt", "a b", &"a".repeat(65)] {
        assert_eq!(Source::new("2024-02-29", doc, 1), Err(ValidationError::InvalidDoc));
    }
    assert_eq!(Source::new("2024-02-29", "main", 0), Err(ValidationError::InvalidRevision));
    assert!(Source::new("2000-02-29", &"x".repeat(64), 1).is_ok());
    assert!(Source::new("2024-02-29", "A_9-b", 1).is_ok());
}

#[test]
fn rejects_bad_lines_but_allows_overlap() {
    assert_eq!(Document::new(source(), vec![line(0, "a")]).unwrap_err(), ValidationError::ZeroLineId);
    assert_eq!(
        Document::new(source(), vec![line(1, "a"), line(1, "b")]).unwrap_err(),
        ValidationError::DuplicateLineId(1)
    );
    for end_ms in [99, 100] {
        let invalid = Line { end_ms, ..line(1, "a") };
        assert_eq!(Document::new(source(), vec![invalid]).unwrap_err(), ValidationError::InvalidTime(1));
    }
    assert!(Document::new(source(), vec![line(1, "a"), line(2, "b")]).is_ok());
}

#[test]
fn only_sentence_punctuation_and_space_are_ignored_within_one_line() {
    let doc = Document::new(source(), vec![line(1, "演示， 甲：0.5 mg；−5% 未完成。"), line(2, "下行")]).unwrap();
    let check = |quote: &str| doc.check(&Citation { source: doc.source(), line_id: 1, quote });
    assert_eq!(check("演示甲 0.5mg，−5%未完成"), Check::Matched { start_ms: 100, end_ms: 700 });
    for quote in ["05", "+5", "0.5g", "−5未完成", "−5%完成", "完成下行", " ，！？； "] {
        assert_eq!(check(quote), Check::Review, "{quote}");
    }
}

#[test]
fn preview_checks_selection_even_without_quotes() {
    let doc = Document::new(source(), vec![line(1, "原文")]).unwrap();
    let old = Source::new("2030-01-02", "main", 1).unwrap();
    let other = Source::new("2030-01-02", "special-demo", 2).unwrap();
    assert_eq!(doc.preview_for(&old, &[]), Err(Check::Stale));
    assert_eq!(doc.preview_for(&other, &[]), Err(Check::WrongDocument));
    let old_quote = Citation { source: &old, line_id: 1, quote: "原文" };
    assert_eq!(doc.check(&old_quote), Check::Stale);
}
