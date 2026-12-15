import { Button, Checkbox, Form, Input, InputNumber, Select, Space } from 'antd';
import { DeleteOutlined, PlusOutlined, FileTextOutlined } from '@ant-design/icons';
import { useT } from '@/src/i18n/LanguageProvider';
import { getEntityId } from '@/src/utils/entityId';
import { DEFAULT_ITEM, TEXT_ITEM, VAT_RATE_OPTIONS, getRowAmount } from '@/src/features/invoicing/components/invoiceFormUtils';
import { AmountInput } from '@/src/ui-kit';
import BoldTextArea from '@/src/shared/components/BoldTextArea';

// The editable invoice-line rows (a Form.List, so it must render inside the
// parent Form). Priced rows: article pick, description, qty/unit/price and the
// computed amount (discount/VAT are hidden, driven by article/reverse-VAT).
// Text rows: a description-only heading/note that carries no amount and renders
// under the priced rows on the PDF.
export default function InvoiceRows({
  articles, watchedItems, watchedReverseVAT, onApplyArticle, onUnitChange, vatRateOptions = VAT_RATE_OPTIONS,
}) {
  const t = useT();
  return (
    <Form.List name="items">
      {(fields, { add, remove }) => (
        <div className="invoice-form__items">
          <div className="invoice-form__items-scroll">
            {fields.map(({ key, name, ...restField }) => {
              const isText = Boolean(watchedItems?.[name]?.isText);
              return (
                <div className={`invoice-form__item${isText ? ' invoice-form__item--text' : ''}`} key={key}>
                  {/* Keep the isText flag in the form value so it persists on save. */}
                  <Form.Item {...restField} name={[name, 'isText']} valuePropName="checked" hidden>
                    <Checkbox />
                  </Form.Item>

                  {isText ? (
                    <Form.Item
                      {...restField}
                      className="invoice-form__description"
                      name={[name, 'description']}
                      label={t('Text row')}
                      rules={[{ required: true, message: t('Please enter text') }]}
                    >
                      <BoldTextArea placeholder={t('Heading or note')} boldLabel={t('Bold')} />
                    </Form.Item>
                  ) : (
                    <>
                      <Form.Item
                        {...restField}
                        name={[name, 'articleNumber']}
                        label={t('Art.nr')}
                        rules={[{ required: true, message: t('Select an article') }]}
                      >
                        <Select
                          showSearch
                          optionFilterProp="label"
                          // the list is as wide as the article names, not as the narrow field
                          popupMatchSelectWidth={false}
                          placeholder={t('Select')}
                          notFoundContent={t('No articles — add one under Articles')}
                          options={articles.map((article) => ({
                            value: article.articleNumber || getEntityId(article),
                            label: [article.articleNumber, article.name].filter(Boolean).join(' ') || '—',
                          }))}
                          onChange={(value) => onApplyArticle(name, value)}
                        />
                      </Form.Item>
                      <Form.Item
                        {...restField}
                        className="invoice-form__description"
                        name={[name, 'description']}
                        label={t('Description')}
                        rules={[{ required: true, message: t('Please enter description') }]}
                      >
                        <Input.TextArea autoSize={{ minRows: 1 }} />
                      </Form.Item>
                      <Form.Item {...restField} name={[name, 'quantity']} label={t('Qty')}>
                        <InputNumber min={0} precision={2} />
                      </Form.Item>
                      <Form.Item {...restField} name={[name, 'unit']} label={t('Unit')}>
                        <Input onChange={(e) => onUnitChange?.(name, e.target.value)} />
                      </Form.Item>
                      <Form.Item {...restField} name={[name, 'price']} label={t('À-price')}>
                        <AmountInput min={0} precision={2} />
                      </Form.Item>
                      <Form.Item {...restField} name={[name, 'discount']} hidden>
                        <InputNumber min={0} max={100} precision={2} />
                      </Form.Item>
                      <Form.Item {...restField} name={[name, 'vatRate']} hidden>
                        <Select
                          options={vatRateOptions}
                          disabled={Boolean(watchedReverseVAT)}
                        />
                      </Form.Item>
                      <Form.Item label={t('Amount')}>
                        <AmountInput
                          value={getRowAmount(watchedItems?.[name])}
                          precision={2}
                          disabled
                          style={{ width: '100%' }}
                        />
                      </Form.Item>
                    </>
                  )}
                  <Button
                    type="text"
                    danger
                    icon={<DeleteOutlined />}
                    onClick={() => remove(name)}
                    disabled={fields.length === 1}
                    aria-label={t('Remove invoice row')}
                  />
                </div>
              );
            })}
          </div>
          <Space>
            <Button icon={<PlusOutlined />} onClick={() => add(DEFAULT_ITEM)}>
              {t('Add row')}
            </Button>
            <Button icon={<FileTextOutlined />} onClick={() => add(TEXT_ITEM)}>
              {t('Add text row')}
            </Button>
          </Space>
        </div>
      )}
    </Form.List>
  );
}
