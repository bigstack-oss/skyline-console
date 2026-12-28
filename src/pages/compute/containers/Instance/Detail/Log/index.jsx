import React, { useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Form, InputNumber, Skeleton } from 'antd';
import { SettingOutlined } from '@ant-design/icons';
import SearchSvgIcon from 'asset/cube/monochrome/search.svg';
import CubeIconButton from 'components/cube/CubeButton/CubeIconButton';
import globalInstanceLogStore from 'src/stores/nova/instance';
import styles from './index.less';

export default function Log({ detail }) {
  const [logs, setLogs] = useState('');
  const [loading, setLoading] = useState(true);

  const getLogs = async (tailSize) => {
    setLoading(true);
    const data = await globalInstanceLogStore.fetchLogs(detail.id, tailSize);
    setLogs(data.output);
    setLoading(false);
  };

  useEffect(() => {
    getLogs(35);
  }, [detail.id]);

  function onFinish(value) {
    getLogs(value.number);
  }

  return (
    <div className={styles.wrapper}>
      <div className={styles['log-header']}>
        <p className={styles.title}>{t('Instance Console Log')}</p>
        <Form
          initialValues={{ number: 35 }}
          onFinish={onFinish}
          className={styles.form}
        >
          <Form.Item name="number" label={t('Log Length')}>
            <InputNumber
              min={1}
              max={100000}
              placeholder={t('Log Length')}
              addonafter={<SettingOutlined />}
            />
          </Form.Item>
          <CubeIconButton
            type="default"
            icon={SearchSvgIcon}
            htmlType="submit"
          />
          <a
            href={`/instances/${detail.id}/logs`}
            target="_blank"
            rel="noopener noreferrer"
          >
            <Button type="primary">{t('View Full Log')}</Button>
          </a>
        </Form>
      </div>

      <div className={styles['log-content']}>
        {loading ? (
          <Skeleton loading={loading} active />
        ) : logs ? (
          <pre>{logs}</pre>
        ) : (
          t('No Logs...')
        )}
      </div>
    </div>
  );
}

Log.propTypes = {
  detail: PropTypes.shape({
    id: PropTypes.string.isRequired,
  }).isRequired,
};
