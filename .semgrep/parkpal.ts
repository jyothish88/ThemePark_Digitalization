// Tests for parkpal.yml: `semgrep --test .semgrep`
declare const NotificationDoc: any, MenuDoc: any, validate: any, schema: any, req: any;

// ruleid: parkpal-mongo-filter-from-request
NotificationDoc.updateMany({ userId: 'u1', ...req.body.filter, readAt: null }, {});

// ruleid: parkpal-mongo-filter-from-request
MenuDoc.findOne({ cafeId: req.query.cafeId });

// ok: parkpal-mongo-filter-from-request
const { ids } = validate(schema, req.body);
NotificationDoc.updateMany({ _id: { $in: ids }, userId: 'u1' }, {});

// ok: parkpal-mongo-filter-from-request
MenuDoc.findOne({ cafeId: validate(schema, req.params.id) });
