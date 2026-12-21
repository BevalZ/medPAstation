//! A match confirms text only, never a clinical conclusion.
#![forbid(unsafe_code)]

use std::collections::HashSet;

#[derive(Debug, PartialEq, Eq)]
pub enum ValidationError {
    InvalidDate,
    InvalidDoc,
    InvalidRevision,
    ZeroLineId,
    DuplicateLineId(u64),
    InvalidTime(u64),
}

#[derive(Clone, Debug, Hash, PartialEq, Eq)]
pub struct Source {
    date: String,
    doc: String,
    revision: u64,
}

impl Source {
    pub fn new(date: &str, doc: &str, revision: u64) -> Result<Self, ValidationError> {
        if !valid_date(date) {
            return Err(ValidationError::InvalidDate);
        }
        if !(1..=64).contains(&doc.len())
            || !doc.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
        {
            return Err(ValidationError::InvalidDoc);
        }
        if revision == 0 {
            return Err(ValidationError::InvalidRevision);
        }
        Ok(Self { date: date.into(), doc: doc.into(), revision })
    }

    pub fn date(&self) -> &str {
        &self.date
    }

    pub fn doc(&self) -> &str {
        &self.doc
    }

    pub fn revision(&self) -> u64 {
        self.revision
    }
}

fn valid_date(date: &str) -> bool {
    if date.len() != 10 || !date.bytes().enumerate().all(|(index, byte)| match index {
        4 | 7 => byte == b'-',
        _ => byte.is_ascii_digit(),
    }) {
        return false;
    }
    // The fixed-width fields above contain only ASCII digits.
    let year: u32 = date[..4].parse().unwrap();
    let month: u32 = date[5..7].parse().unwrap();
    let day: u32 = date[8..].parse().unwrap();
    let leap = year % 4 == 0 && (year % 100 != 0 || year % 400 == 0);
    let days = match month {
        2 if leap => 29,
        2 => 28,
        4 | 6 | 9 | 11 => 30,
        1..=12 => 31,
        _ => return false,
    };
    year > 0 && (1..=days).contains(&day)
}

fn normalize(text: &str) -> String {
    text.chars()
        .filter(|c| !c.is_whitespace() && !"，。！？；：、,!?;".contains(*c))
        .collect()
}

#[derive(Debug)]
pub struct Line {
    pub id: u64,
    pub start_ms: u64,
    pub end_ms: u64,
    pub text: String,
}

#[derive(Debug)]
pub struct Document {
    source: Source,
    lines: Vec<Line>,
}

pub struct Citation<'a> {
    pub source: &'a Source,
    pub line_id: u64,
    pub quote: &'a str,
}

#[derive(Debug, PartialEq, Eq)]
pub enum Check {
    WrongDocument,
    Stale,
    MissingLine,
    Review,
    Matched { start_ms: u64, end_ms: u64 },
}

#[derive(Debug, PartialEq, Eq)]
pub struct Preview {
    pub source: Source,
    pub confirmed: usize,
    pub review: usize,
}

impl Document {
    pub fn new(source: Source, lines: Vec<Line>) -> Result<Self, ValidationError> {
        let mut ids = HashSet::new();
        for line in &lines {
            if line.id == 0 {
                return Err(ValidationError::ZeroLineId);
            }
            if !ids.insert(line.id) {
                return Err(ValidationError::DuplicateLineId(line.id));
            }
            if line.start_ms >= line.end_ms {
                return Err(ValidationError::InvalidTime(line.id));
            }
        }
        Ok(Self { source, lines })
    }

    pub fn source(&self) -> &Source {
        &self.source
    }

    pub fn lines(&self) -> &[Line] {
        &self.lines
    }

    fn check_source(&self, source: &Source) -> Result<(), Check> {
        if source.date != self.source.date || source.doc != self.source.doc {
            return Err(Check::WrongDocument);
        }
        if source.revision != self.source.revision {
            return Err(Check::Stale);
        }
        Ok(())
    }

    pub fn check(&self, c: &Citation<'_>) -> Check {
        if let Err(reason) = self.check_source(c.source) {
            return reason;
        }
        let Some(line) = self.lines.iter().find(|line| line.id == c.line_id) else {
            return Check::MissingLine;
        };
        let quote = normalize(c.quote);
        if quote.is_empty() || !normalize(&line.text).contains(&quote) {
            return Check::Review;
        }
        Check::Matched {
            start_ms: line.start_ms,
            end_ms: line.end_ms,
        }
    }

    /// A count-only preview. No audio, quotes or transcript are returned.
    pub fn preview(&self, citations: &[Citation<'_>]) -> Result<Preview, Check> {
        self.preview_for(self.source(), citations)
    }

    pub fn preview_for(
        &self,
        selected: &Source,
        citations: &[Citation<'_>],
    ) -> Result<Preview, Check> {
        self.check_source(selected)?;
        let mut result = Preview {
            source: self.source.clone(),
            confirmed: 0,
            review: 0,
        };
        for c in citations {
            match self.check(c) {
                Check::Matched { .. } => result.confirmed += 1,
                Check::Review | Check::MissingLine => result.review += 1,
                err => return Err(err),
            }
        }
        Ok(result)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> Document {
        Document::new(
            Source::new("2030-01-02", "main", 2).unwrap(),
            vec![Line {
                id: 1,
                start_ms: 100,
                end_ms: 700,
                text: "演示内容".into(),
            }],
        ).unwrap()
    }

    #[test]
    fn match_returns_position() {
        let d = sample();
        let c = Citation {
            source: &d.source,
            line_id: 1,
            quote: "演示",
        };
        assert_eq!(
            d.check(&c),
            Check::Matched {
                start_ms: 100,
                end_ms: 700
            }
        );
    }

    #[test]
    fn rejects_mixed_documents_and_dates() {
        let d = sample();
        for changed in [
            Source::new("2030-01-02", "special-demo", 2).unwrap(),
            Source::new("2030-01-03", "main", 2).unwrap(),
        ] {
            let c = Citation {
                source: &changed,
                line_id: 1,
                quote: "演示",
            };
            assert_eq!(d.preview(&[c]), Err(Check::WrongDocument));
        }
    }

    #[test]
    fn stale_revision_blocks_preview_even_if_text_matches() {
        let d = sample();
        let old = Source::new("2030-01-02", "main", 1).unwrap();
        let c = Citation {
            source: &old,
            line_id: 1,
            quote: "演示",
        };
        assert_eq!(d.preview(&[c]), Err(Check::Stale));
    }

    #[test]
    fn uncertain_quotes_remain_in_review() {
        let d = sample();
        let refs =
            [(1, " "), (5, "演示"), (1, "其他"), (1, "内容")].map(|(line_id, quote)| Citation {
                source: &d.source,
                line_id,
                quote,
            });
        let result = d.preview(&refs).unwrap();
        assert_eq!((result.confirmed, result.review), (1, 3));
    }
}
